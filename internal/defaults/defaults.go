package defaults

import (
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
)

// DefaultAvatarName is the filename of the primary flagship starter avatar.
const DefaultAvatarName = "avatar.svg"

// BuiltinPrefix identifies an in-memory embedded default SVG (`@default~<filename>`)
// so built-in defaults coexist with user files of the exact same filename on disk.
const BuiltinPrefix = "@default~"

// BuiltinKey returns the virtual identifier for an embedded default SVG (e.g. "@default~avatar.svg").
func BuiltinKey(name string) string {
	base := path.Base(strings.ReplaceAll(strings.TrimSpace(name), `\`, "/"))
	if parsed, ok := ParseBuiltinKey(base); ok {
		return BuiltinPrefix + parsed
	}
	return BuiltinPrefix + base
}

// ParseBuiltinKey extracts the underlying embedded filename from a "@default~<name>" key
// or a full path ending in "@default~<name>".
func ParseBuiltinKey(key string) (string, bool) {
	trimmed := strings.TrimSpace(key)
	if trimmed == "" {
		return "", false
	}
	base := path.Base(strings.ReplaceAll(trimmed, `\`, "/"))
	if len(base) <= len(BuiltinPrefix) || !strings.EqualFold(base[:len(BuiltinPrefix)], BuiltinPrefix) {
		return "", false
	}
	name := strings.TrimSpace(base[len(BuiltinPrefix):])
	if name == "" || name == "." || strings.ContainsAny(name, `/\`) {
		return "", false
	}
	return name, true
}

// FormatDisplayLabel formats "@default~avatar.svg" as "avatar.svg (default)" for UI display,
// leaving user file paths unchanged.
func FormatDisplayLabel(key string) string {
	if name, ok := ParseBuiltinKey(key); ok {
		return name + " (default)"
	}
	return key
}

// FS embeds the built-in starter avatars and accessories so SVGTuber works
// out-of-the-box as a standalone single binary while still seeding editable
// copies into the user's workspace directory.
//
//go:embed avatars/*.svg accessories/*.svg
var FS embed.FS

// ReadAvatar returns the raw SVG bytes of a built-in starter avatar by filename or BuiltinKey.
func ReadAvatar(name string) ([]byte, error) {
	if parsed, ok := ParseBuiltinKey(name); ok {
		name = parsed
	}
	base := path.Base(strings.ReplaceAll(strings.TrimSpace(name), `\`, "/"))
	if base == "" || base == "." || base == "/" {
		return nil, fmt.Errorf("invalid avatar filename %q", name)
	}
	return FS.ReadFile(path.Join("avatars", base))
}

// ListAvatars returns the sorted filenames of all built-in starter avatars.
func ListAvatars() ([]string, error) {
	return listSVGDir("avatars")
}

// ReadAccessory returns the raw SVG bytes of a built-in starter accessory by filename or BuiltinKey.
func ReadAccessory(name string) ([]byte, error) {
	if parsed, ok := ParseBuiltinKey(name); ok {
		name = parsed
	}
	base := path.Base(strings.ReplaceAll(strings.TrimSpace(name), `\`, "/"))
	if base == "" || base == "." || base == "/" {
		return nil, fmt.Errorf("invalid accessory filename %q", name)
	}
	return FS.ReadFile(path.Join("accessories", base))
}

// ListAccessories returns the sorted filenames of all built-in starter accessories.
func ListAccessories() ([]string, error) {
	return listSVGDir("accessories")
}

func listSVGDir(sub string) ([]string, error) {
	entries, err := fs.ReadDir(FS, sub)
	if err != nil {
		return nil, err
	}
	var names []string
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		if strings.HasSuffix(strings.ToLower(e.Name()), ".svg") {
			names = append(names, e.Name())
		}
	}
	sort.Strings(names)
	return names, nil
}

// DefaultWorkspaceDir returns the user's editable SVGTuber workspace directory
// (~/Documents/SVGTuber), falling back to a temporary directory if no home directory is set.
func DefaultWorkspaceDir() string {
	if home, err := os.UserHomeDir(); err == nil && home != "" {
		return filepath.Join(home, "Documents", "SVGTuber")
	}
	return filepath.Join(os.TempDir(), "SVGTuber")
}

// SeedWorkspace populates dir and dir/accessories with any built-in starter
// avatars and accessories that are not already present on disk. Existing user
// files are never overwritten.
func SeedWorkspace(dir string) error {
	if strings.TrimSpace(dir) == "" {
		return errors.New("workspace directory cannot be empty")
	}
	accDir := filepath.Join(dir, "accessories")
	if err := os.MkdirAll(accDir, 0o755); err != nil {
		return fmt.Errorf("create workspace directories: %w", err)
	}

	avatars, err := ListAvatars()
	if err != nil {
		return fmt.Errorf("list embedded avatars: %w", err)
	}
	for _, name := range avatars {
		dst := filepath.Join(dir, name)
		if _, statErr := os.Stat(dst); statErr == nil {
			continue
		}
		data, readErr := ReadAvatar(name)
		if readErr != nil {
			return readErr
		}
		if writeErr := os.WriteFile(dst, data, 0o644); writeErr != nil {
			return fmt.Errorf("write starter avatar %s: %w", name, writeErr)
		}
	}

	accessories, err := ListAccessories()
	if err != nil {
		return fmt.Errorf("list embedded accessories: %w", err)
	}
	for _, name := range accessories {
		dst := filepath.Join(accDir, name)
		if _, statErr := os.Stat(dst); statErr == nil {
			continue
		}
		data, readErr := ReadAccessory(name)
		if readErr != nil {
			return readErr
		}
		if writeErr := os.WriteFile(dst, data, 0o644); writeErr != nil {
			return fmt.Errorf("write starter accessory %s: %w", name, writeErr)
		}
	}

	return nil
}
