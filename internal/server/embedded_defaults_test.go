package server

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/mrpoundsign/SVGTuber/internal/config"
	"github.com/mrpoundsign/SVGTuber/internal/defaults"
	"github.com/mrpoundsign/SVGTuber/internal/tracking"
)

func TestServer_EmbeddedDefaultsFallbackWithoutDiskFiles(t *testing.T) {
	emptyDir := t.TempDir()
	virtualAvatarPath := filepath.Join(emptyDir, defaults.BuiltinKey(defaults.DefaultAvatarName))

	cfgMgr, err := config.NewManager(filepath.Join(emptyDir, "settings.json"))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}

	srv := New(0, virtualAvatarPath, NewHub(), tracking.NewEngine(), cfgMgr)

	// 1. /avatar.svg serves embedded flagship avatar even with emptyDir
	recSVG := httptest.NewRecorder()
	srv.handleAvatarSVG(recSVG, httptest.NewRequest(http.MethodGet, "/avatar.svg", nil))
	if recSVG.Code != http.StatusOK {
		t.Fatalf("expected 200 from /avatar.svg, got %d", recSVG.Code)
	}
	if !strings.Contains(recSVG.Body.String(), "Head_Group") {
		t.Fatalf("expected embedded flagship SVG containing Head_Group, got %d bytes", recSVG.Body.Len())
	}

	// 2. /api/avatars returns empty disk avatars[] and all "(default)" entries in options[]
	recList := httptest.NewRecorder()
	srv.handleAPIAvatars(recList, httptest.NewRequest(http.MethodGet, "/api/avatars", nil))
	if recList.Code != http.StatusOK {
		t.Fatalf("expected 200 from /api/avatars, got %d", recList.Code)
	}
	var avatarsResp struct {
		Avatars []string       `json:"avatars"`
		Options []AvatarOption `json:"options"`
	}
	if err := json.Unmarshal(recList.Body.Bytes(), &avatarsResp); err != nil {
		t.Fatalf("unmarshal /api/avatars: %v", err)
	}
	if len(avatarsResp.Avatars) != 0 {
		t.Errorf("expected 0 disk avatars in emptyDir, got %v", avatarsResp.Avatars)
	}
	labels := make([]string, 0, len(avatarsResp.Options))
	for _, o := range avatarsResp.Options {
		labels = append(labels, o.Label)
	}
	for _, want := range []string{
		"avatar.svg (default)",
		"classic_avatar.svg (default)",
		"cow_avatar.svg (default)",
		"robot_avatar.svg (default)",
		"triangle_robot_avatar.svg (default)",
	} {
		if !slices.Contains(labels, want) {
			t.Errorf("expected %q in /api/avatars options %v", want, labels)
		}
	}

	// 3. /api/avatars/select can switch to another embedded starter avatar without writing to disk
	recSel := httptest.NewRecorder()
	reqSel := httptest.NewRequest(http.MethodPost, "/api/avatars/select", strings.NewReader(`{"avatar":"@default~classic_avatar.svg"}`))
	srv.handleAPIAvatarSelect(recSel, reqSel)
	if recSel.Code != http.StatusOK {
		t.Fatalf("expected 200 switching to @default~classic_avatar.svg, got %d: %s", recSel.Code, recSel.Body.String())
	}
	if entries, _ := os.ReadDir(emptyDir); len(entries) != 1 { // only settings.json
		t.Errorf("expected switching to built-in avatar not to pollute disk workspace, got %d entries", len(entries))
	}

	// 4. /api/accessories and /accessories/@default~sunglasses.svg serve embedded starter accessories
	recAccList := httptest.NewRecorder()
	srv.handleAPIAccessories(recAccList, httptest.NewRequest(http.MethodGet, "/api/accessories", nil))
	if recAccList.Code != http.StatusOK {
		t.Fatalf("expected 200 from /api/accessories, got %d", recAccList.Code)
	}
	var accResp struct {
		AvailableFiles []string          `json:"availableFiles"`
		Options        []AccessoryOption `json:"options"`
	}
	if err := json.Unmarshal(recAccList.Body.Bytes(), &accResp); err != nil {
		t.Fatalf("unmarshal /api/accessories: %v", err)
	}
	if !slices.Contains(accResp.AvailableFiles, "sunglasses.svg") {
		t.Errorf("expected sunglasses.svg in embedded /api/accessories fallback, got %v", accResp.AvailableFiles)
	}

	recAccFile := httptest.NewRecorder()
	srv.handleAccessoryFile(recAccFile, httptest.NewRequest(http.MethodGet, "/accessories/@default~sunglasses.svg", nil))
	if recAccFile.Code != http.StatusOK || recAccFile.Body.Len() == 0 {
		t.Fatalf("expected 200 serving embedded @default~sunglasses.svg, got %d", recAccFile.Code)
	}
}

func TestServer_UserAvatarAndBuiltinDefaultSameFilenameCoexist(t *testing.T) {
	wsDir := t.TempDir()
	userAvatarPath := filepath.Join(wsDir, "avatar.svg")
	userSVG := `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g id="User_Custom_Head" data-name="User_Custom_Head [Follow {yaw: 10}]"><circle cx="50" cy="50" r="20"/></g></svg>`
	if err := os.WriteFile(userAvatarPath, []byte(userSVG), 0o644); err != nil {
		t.Fatalf("write user avatar.svg: %v", err)
	}

	cfgMgr, err := config.NewManager(filepath.Join(wsDir, "settings.json"))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}

	srv := New(0, userAvatarPath, NewHub(), tracking.NewEngine(), cfgMgr)

	// 1. /api/avatars options include BOTH user "avatar.svg" AND embedded "avatar.svg (default)"
	recList := httptest.NewRecorder()
	srv.handleAPIAvatars(recList, httptest.NewRequest(http.MethodGet, "/api/avatars", nil))
	var resp struct {
		Options []AvatarOption `json:"options"`
	}
	if err := json.Unmarshal(recList.Body.Bytes(), &resp); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	hasUser := false
	hasDefault := false
	for _, opt := range resp.Options {
		if opt.Value == "avatar.svg" && opt.Label == "avatar.svg" && !opt.Builtin {
			hasUser = true
		}
		if opt.Value == "@default~avatar.svg" && opt.Label == "avatar.svg (default)" && opt.Builtin {
			hasDefault = true
		}
	}
	if !hasUser || !hasDefault {
		t.Fatalf("expected both user 'avatar.svg' and 'avatar.svg (default)' in options, got %+v", resp.Options)
	}

	// 2. Initially serves user's on-disk avatar.svg
	recSVG1 := httptest.NewRecorder()
	srv.handleAvatarSVG(recSVG1, httptest.NewRequest(http.MethodGet, "/avatar.svg", nil))
	if !strings.Contains(recSVG1.Body.String(), "User_Custom_Head") {
		t.Fatalf("expected user's avatar.svg initially, got: %s", recSVG1.Body.String())
	}

	// 3. Switching to "@default~avatar.svg" serves embedded flagship avatar WITHOUT modifying user's avatar.svg
	recSelDefault := httptest.NewRecorder()
	srv.handleAPIAvatarSelect(
		recSelDefault,
		httptest.NewRequest(http.MethodPost, "/api/avatars/select", strings.NewReader(`{"avatar":"@default~avatar.svg"}`)),
	)
	if recSelDefault.Code != http.StatusOK {
		t.Fatalf("select @default~avatar.svg failed: %d %s", recSelDefault.Code, recSelDefault.Body.String())
	}

	recSVG2 := httptest.NewRecorder()
	srv.handleAvatarSVG(recSVG2, httptest.NewRequest(http.MethodGet, "/avatar.svg", nil))
	if !strings.Contains(recSVG2.Body.String(), "SVGTuber_Studio_Avatar") {
		t.Fatalf("expected embedded flagship SVGTuber_Studio_Avatar after selecting @default~avatar.svg")
	}

	diskAfter, _ := os.ReadFile(userAvatarPath)
	if string(diskAfter) != userSVG {
		t.Fatalf("user's on-disk avatar.svg was modified!")
	}

	// 4. Switching back to "avatar.svg" serves user's on-disk avatar.svg again
	recSelUser := httptest.NewRecorder()
	srv.handleAPIAvatarSelect(
		recSelUser,
		httptest.NewRequest(http.MethodPost, "/api/avatars/select", strings.NewReader(`{"avatar":"avatar.svg"}`)),
	)
	if recSelUser.Code != http.StatusOK {
		t.Fatalf("select user avatar.svg failed: %d %s", recSelUser.Code, recSelUser.Body.String())
	}

	recSVG3 := httptest.NewRecorder()
	srv.handleAvatarSVG(recSVG3, httptest.NewRequest(http.MethodGet, "/avatar.svg", nil))
	if !strings.Contains(recSVG3.Body.String(), "User_Custom_Head") {
		t.Fatalf("expected user's avatar.svg after switching back")
	}
}
