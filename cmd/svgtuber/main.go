package main

import (
	"bufio"
	"context"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"

	"github.com/mrpoundsign/appinstaller/pkg/updater"
	"github.com/mrpoundsign/SVGTuber/internal/config"
	"github.com/mrpoundsign/SVGTuber/internal/defaults"
	"github.com/mrpoundsign/SVGTuber/internal/mcp"
	"github.com/mrpoundsign/SVGTuber/internal/server"
	"github.com/mrpoundsign/SVGTuber/internal/tracking"
	"github.com/mrpoundsign/SVGTuber/internal/watcher"
)

var (
	version = "dev"
	commit  = "none"
	date    = "unknown"
)

func main() {
	// Clean up any leftover .old executable from a previous portable self-update
	if selfExe := updater.ResolveTargetExecutable(""); selfExe != "" {
		_ = os.Remove(selfExe + ".old")
	}

	avatarFlag := flag.String("avatar", "", "Path to the Inkscape SVG avatar file (saved to config when specified)")
	port := flag.Int("port", config.DefaultPort, "Port for the HTTP and WebSocket server (saved to config when specified)")
	openStudio := flag.Bool("open-studio", false, "Automatically open the Studio control page in default browser on startup")
	streamerModeFlag := flag.Bool("streamer-mode", false, "Enable Streamer Mode privacy protection (hides URLs and local paths in terminal and Studio)")
	headlessFlag := flag.Bool("headless", false, "Run without the desktop control window (console mode)")
	showVersion := flag.Bool("version", false, "Print version information and exit")
	checkUpdate := flag.Bool("check-update", false, "Check GitHub Releases for a newer version and exit")
	applyUpdate := flag.Bool("update", false, "Download, verify (SHA-256), and install the latest SVGTuber update")
	mcpFlag := flag.Bool("mcp", false, "Run as Model Context Protocol (MCP) stdio server for Vectorcraft rigging and control")
	flag.Parse()

	portExplicit := false
	streamerExplicit := false
	flag.Visit(func(f *flag.Flag) {
		if f.Name == "port" {
			portExplicit = true
		}
		if f.Name == "streamer-mode" {
			streamerExplicit = true
		}
	})

	if *showVersion {
		fmt.Printf("svgtuber %s (commit: %s, built: %s)\n", version, commit, date)
		return
	}

	if *checkUpdate || *applyUpdate {
		if err := runCLIUpdate(*applyUpdate); err != nil {
			log.Fatalf("Update failed: %v", err)
		}
		return
	}

	if *mcpFlag {
		log.SetOutput(os.Stderr)
		mcpServer := mcp.NewServer(os.Stdin, os.Stdout)
		if err := mcpServer.Run(); err != nil {
			log.Fatalf("Error running SVGTuber MCP server: %v", err)
		}
		return
	}

	logSink := NewAppLogSink(DefaultLogPath(), *headlessFlag)
	log.Printf("[Startup] SVGTuber %s starting (log file: %s)", version, logSink.FilePath())

	cfgMgr, err := config.NewManager()
	if err != nil {
		log.Printf("[Warning] Failed to initialize config manager: %v (using defaults)", err)
	}
	if cfgMgr != nil {
		if portExplicit {
			if err := cfgMgr.SetPort(*port); err != nil {
				log.Printf("[Warning] Failed to save port to config: %v", err)
			}
		} else {
			*port = cfgMgr.GetPort()
		}
		if streamerExplicit {
			_ = cfgMgr.SetStreamerMode(*streamerModeFlag)
		}
	}

	isStreamerMode := func() bool {
		if cfgMgr != nil {
			return cfgMgr.GetStreamerMode()
		}
		return *streamerModeFlag
	}

	// Resolve avatar path:
	// 1. Explicit -avatar flag (persisted to config)
	// 2. avatar.svg in current working directory (persisted to config)
	// 3. Previously saved avatar path in config
	// 4. Fallback to Documents\SVGTuber\avatar.svg, installed avatar.svg, or testdata/test_avatar.svg
	var avatarPath string
	if *avatarFlag != "" {
		rawFlag := strings.TrimSpace(*avatarFlag)
		if lower := strings.ToLower(rawFlag); strings.HasSuffix(lower, " (default)") {
			rawFlag = defaults.BuiltinKey(strings.TrimSpace(rawFlag[:len(rawFlag)-len(" (default)")]))
		}
		if builtinName, ok := defaults.ParseBuiltinKey(rawFlag); ok {
			if _, err := defaults.ReadAvatar(builtinName); err != nil {
				_ = logSink.Close()
				log.Fatalf("Unknown built-in default avatar: %s", *avatarFlag)
			}
			wsDir := defaults.DefaultWorkspaceDir()
			if cfgMgr != nil && cfgMgr.GetAvatarDir() != "" {
				wsDir = cfgMgr.GetAvatarDir()
			}
			_ = os.MkdirAll(filepath.Join(wsDir, "accessories"), 0o755)
			avatarPath = filepath.Join(wsDir, defaults.BuiltinKey(builtinName))
		} else {
			absPath, err := filepath.Abs(rawFlag)
			if err != nil {
				absPath = rawFlag
			}
			if _, err := os.Stat(absPath); os.IsNotExist(err) {
				_ = logSink.Close()
				log.Fatalf("Specified avatar SVG file does not exist: %s", *avatarFlag)
			}
			avatarPath = absPath
		}
		if cfgMgr != nil {
			if err := cfgMgr.SetAvatarLocation(avatarPath); err != nil {
				log.Printf("[Warning] Failed to save avatar path to config: %v", err)
			}
		}
	} else {
		defaultWS := defaults.DefaultWorkspaceDir()
		_ = os.MkdirAll(filepath.Join(defaultWS, "accessories"), 0o755)

		cwdAvatar := "avatar.svg"
		if _, err := os.Stat(cwdAvatar); err == nil {
			abs, err := filepath.Abs(cwdAvatar)
			if err != nil {
				abs = cwdAvatar
			}
			avatarPath = abs
			if cfgMgr != nil {
				_ = cfgMgr.SetAvatarLocation(abs)
			}
			if !isStreamerMode() {
				log.Printf("[Config] Found 'avatar.svg' in current directory; saved to config: %s", abs)
			}
		} else if cfgMgr != nil && cfgMgr.GetActiveAvatarPath() != "" {
			saved := cfgMgr.GetActiveAvatarPath()
			if builtinName, ok := defaults.ParseBuiltinKey(saved); ok {
				if _, embErr := defaults.ReadAvatar(builtinName); embErr == nil {
					wsDir := cfgMgr.GetAvatarDir()
					if wsDir == "" {
						wsDir = defaultWS
					}
					avatarPath = filepath.Join(wsDir, defaults.BuiltinKey(builtinName))
					if !isStreamerMode() {
						log.Printf("[Config] Using saved built-in default avatar: %s", defaults.FormatDisplayLabel(avatarPath))
					}
				}
			} else if _, err := os.Stat(saved); err == nil {
				avatarPath = saved
				if !isStreamerMode() {
					log.Printf("[Config] Using avatar from saved config: %s", saved)
				}
			} else if !isStreamerMode() {
				log.Printf("[Config] Previously saved avatar path does not exist: %s", saved)
			}
		}

		if avatarPath == "" {
			userDocsAvatar := filepath.Join(defaultWS, defaults.DefaultAvatarName)
			if _, err := os.Stat(userDocsAvatar); err == nil {
				if abs, err := filepath.Abs(userDocsAvatar); err == nil {
					avatarPath = abs
				} else {
					avatarPath = userDocsAvatar
				}
				if cfgMgr != nil {
					_ = cfgMgr.SetAvatarLocation(avatarPath)
				}
				if !isStreamerMode() {
					log.Printf("[Config] Found user avatar in workspace: %s", avatarPath)
				}
			} else if builtinPath, err := ensureDefaultAvatarWorkspace(defaultWS); err == nil {
				avatarPath = builtinPath
				if cfgMgr != nil {
					_ = cfgMgr.SetAvatarLocation(avatarPath)
				}
				if !isStreamerMode() {
					log.Printf("[Config] Using embedded default avatar: %s (workspace: %s)", defaults.FormatDisplayLabel(avatarPath), defaultWS)
				}
			}
		}
	}

	hub := server.NewHub()
	engine := tracking.NewEngine(cfgMgr)
	srv := server.New(*port, avatarPath, hub, engine, cfgMgr)
	srv.SetVersion(version, commit, date)

	if err := srv.Start(); err != nil {
		_ = logSink.Close()
		log.Fatalf("Failed to start server: %v", err)
	}
	defer func() { _ = logSink.Close() }()

	// Initialize file watcher for live reload
	fw, err := watcher.New(avatarPath, 100*time.Millisecond, func() {
		log.Printf("[Watcher] Avatar updated on disk. Broadcasting reload to overlays.")
		if _, err := srv.ReloadRig(); err != nil {
			log.Printf("[Watcher] Error reloading rig: %v", err)
		}
		hub.BroadcastReload()
	})
	if err != nil {
		log.Printf("[Warning] File watcher failed to initialize: %v (hot reload disabled)", err)
	} else {
		srv.SetWatcher(fw)
		defer func() { _ = fw.Close() }()
	}

	studioURL := fmt.Sprintf("http://localhost:%d/studio", *port)
	overlayURL := fmt.Sprintf("http://localhost:%d/overlay", *port)

	runAppUI(srv, cfgMgr, logSink, studioURL, overlayURL, *openStudio, *headlessFlag)
}

func formatBannerBannerLines(ver, avatarPath, avatarDir, studioURL, overlayURL, configPath string, streamerMode bool) []string {
	lines := []string{
		"====================================================",
		"  SVGTuber " + ver + " - Vector VTuber Engine",
		"====================================================",
	}
	if streamerMode {
		baseName := filepath.Base(strings.ReplaceAll(avatarPath, `\`, "/"))
		lines = append(lines,
			"  [STREAMER MODE: ON — URLs & Local Paths Hidden]",
			"  Avatar:      "+defaults.FormatDisplayLabel(baseName),
			"  Studio:      [Hidden in Streamer Mode]",
			"  OBS Overlay: [Hidden in Streamer Mode]",
		)
	} else {
		displayAvatar := avatarPath
		if _, ok := defaults.ParseBuiltinKey(avatarPath); ok {
			displayAvatar = defaults.FormatDisplayLabel(avatarPath)
		}
		lines = append(lines,
			"  Avatar:      "+displayAvatar,
			"  Avatar Dir:  "+avatarDir,
			"  Studio:      "+studioURL,
			"  OBS Overlay: "+overlayURL,
		)
		if configPath != "" {
			lines = append(lines, "  Settings:    "+configPath)
		}
	}
	lines = append(lines,
		"----------------------------------------------------",
		"  Commands (type and press Enter):",
		"    [Enter] or [s] -> Open Studio in default browser",
		"    [o]            -> Open Avatar folder",
		"    [m]            -> Toggle Streamer Mode (hide/show URLs)",
		"    [q] or Ctrl+C  -> Quit SVGTuber",
		"====================================================",
	)
	return lines
}

func printTerminalBanner(srv *server.Server, cfgMgr *config.Manager, studioURL, overlayURL string) {
	streamerMode := false
	configPath := ""
	if cfgMgr != nil {
		streamerMode = cfgMgr.GetStreamerMode()
		if p, err := cfgMgr.ConfigPath(); err == nil {
			configPath = p
		}
	}
	for _, line := range formatBannerBannerLines(
		version,
		srv.AvatarPath(),
		srv.AvatarDir(),
		studioURL,
		overlayURL,
		configPath,
		streamerMode,
	) {
		fmt.Println(line)
	}
}

func runHeadlessLoop(srv *server.Server, cfgMgr *config.Manager, studioURL, overlayURL string, openStudio bool) {
	printTerminalBanner(srv, cfgMgr, studioURL, overlayURL)

	if openStudio {
		go openBrowser(studioURL)
	}

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)

	// Interactive terminal hotkeys ([Enter]/[s] = Open Studio, [o] = Open Avatar Dir, [m] = Toggle Streamer Mode, [q] = Quit)
	go func() {
		scanner := bufio.NewScanner(os.Stdin)
		for scanner.Scan() {
			cmd := strings.TrimSpace(strings.ToLower(scanner.Text()))
			switch cmd {
			case "", "s", "studio", "open":
				fmt.Println("-> Opening SVGTuber Studio in default browser...")
				go openBrowser(studioURL)
			case "o", "dir", "folder":
				fmt.Println("-> Opening Avatar folder...")
				_ = server.OpenDirectory(srv.AvatarDir())
			case "m", "streamer":
				if cfgMgr != nil {
					next := !cfgMgr.GetStreamerMode()
					_ = cfgMgr.SetStreamerMode(next)
					srv.BroadcastStreamerMode(next)
					printTerminalBanner(srv, cfgMgr, studioURL, overlayURL)
				}
			case "q", "quit", "exit":
				stop <- os.Interrupt
				return
			default:
				fmt.Println("Press [Enter] or [s] to open Studio, [o] to open Avatar folder, [m] to toggle Streamer Mode, or [q] to quit.")
			}
		}
	}()

	<-stop

	shutdownServer(srv)
}

func shutdownServer(srv *server.Server) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if err := srv.Shutdown(ctx); err != nil && err != http.ErrServerClosed {
		log.Printf("Shutdown error: %v", err)
	}
}

func openFileInOS(filePath string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", filePath)
	case "darwin":
		cmd = exec.Command("open", filePath)
	default:
		cmd = exec.Command("xdg-open", filePath)
	}
	_ = cmd.Start()
}

func openBrowser(url string) {
	time.Sleep(200 * time.Millisecond)
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	case "darwin":
		cmd = exec.Command("open", url)
	default:
		if _, err := exec.LookPath("wslview"); err == nil {
			cmd = exec.Command("wslview", url)
		} else if _, err := exec.LookPath("cmd.exe"); err == nil {
			cmd = exec.Command("cmd.exe", "/c", "start", "", url)
		} else {
			cmd = exec.Command("xdg-open", url)
		}
	}
	_ = cmd.Start()
}

func ensureDefaultAvatarWorkspace(wsDir string) (string, error) {
	if err := os.MkdirAll(filepath.Join(wsDir, "accessories"), 0o755); err != nil {
		return "", err
	}
	target := filepath.Join(wsDir, defaults.BuiltinKey(defaults.DefaultAvatarName))
	if abs, err := filepath.Abs(target); err == nil {
		return abs, nil
	}
	return target, nil
}

func defaultAvatarCandidates() []string {
	var candidates []string
	if home, err := os.UserHomeDir(); err == nil && home != "" {
		candidates = append(candidates, filepath.Join(home, "Documents", "SVGTuber", "avatar.svg"))
	}
	if exe, err := os.Executable(); err == nil && exe != "" {
		exeDir := filepath.Dir(exe)
		candidates = append(candidates,
			filepath.Join(exeDir, "avatar.svg"),
			filepath.Join(exeDir, "testdata", "test_avatar.svg"),
		)
	}
	candidates = append(candidates, "testdata/test_avatar.svg")
	return candidates
}

func currentNormalizedVersion() string {
	curVer := version
	if curVer == "" || curVer == "dev" {
		return "0.0.10"
	}
	return updater.NormalizeVersion(curVer)
}

func runCLIUpdate(apply bool) error {
	curVer := currentNormalizedVersion()
	chk := updater.NewChecker("mrpoundsign", "SVGTuber")
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	defer cancel()

	rel, isNewer, err := chk.CheckLatest(ctx, curVer)
	if err != nil {
		return err
	}
	if !isNewer {
		fmt.Printf("SVGTuber is already up to date (current: %s, latest: %s).\n", curVer, rel.Version)
		return nil
	}

	fmt.Printf("Update available: %s -> %s (%s)\n", curVer, rel.Version, rel.HTMLURL)
	if !apply {
		fmt.Println("Run 'svgtuber -update' to download, verify SHA-256, and install the update.")
		return nil
	}

	exePath := updater.ResolveTargetExecutable("")
	mode := updater.DetectInstallMode(exePath)
	asset, err := updater.SelectAsset(rel, mode, runtime.GOOS, runtime.GOARCH)
	if err != nil {
		return err
	}

	destDir := filepath.Join(os.TempDir(), "svgtuber-update")
	fmt.Printf("Downloading and verifying %s (%s)...\n", asset.Name, mode)
	verifiedPath, err := chk.DownloadAndVerify(ctx, rel, asset, destDir, nil)
	if err != nil {
		return err
	}
	fmt.Printf("✓ SHA-256 verified: %s\n", verifiedPath)
	return updater.ApplyAndRestart(verifiedPath, exePath, mode, func() {
		os.Exit(0)
	})
}
