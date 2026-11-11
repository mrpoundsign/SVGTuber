package defaults_test

import (
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/mrpoundsign/SVGTuber/internal/defaults"
	"github.com/mrpoundsign/SVGTuber/internal/mcp"
	"github.com/mrpoundsign/SVGTuber/internal/rig"
	"github.com/mrpoundsign/SVGTuber/internal/server"
	"github.com/mrpoundsign/SVGTuber/internal/svg"
)

func TestEmbeddedAvatarsAndAccessories(t *testing.T) {
	avatars, err := defaults.ListAvatars()
	if err != nil {
		t.Fatalf("ListAvatars: %v", err)
	}
	wantAvatars := []string{
		"avatar.svg",
		"classic_avatar.svg",
		"cow_avatar.svg",
		"robot_avatar.svg",
		"triangle_robot_avatar.svg",
	}
	if !slices.Equal(avatars, wantAvatars) {
		t.Fatalf("ListAvatars() = %v, want %v", avatars, wantAvatars)
	}

	for _, name := range avatars {
		data, err := defaults.ReadAvatar(name)
		if err != nil {
			t.Fatalf("ReadAvatar(%q): %v", name, err)
		}
		if len(data) < 500 {
			t.Fatalf("ReadAvatar(%q) unexpectedly small (%d bytes)", name, len(data))
		}
		if _, err := svg.PreprocessSVG(data); err != nil {
			t.Fatalf("PreprocessSVG(%q): %v", name, err)
		}
	}

	accs, err := defaults.ListAccessories()
	if err != nil {
		t.Fatalf("ListAccessories: %v", err)
	}
	wantAccs := []string{
		"cat_ears.svg",
		"sunglasses.svg",
		"sweat_drop.svg",
	}
	if !slices.Equal(accs, wantAccs) {
		t.Fatalf("ListAccessories() = %v, want %v", accs, wantAccs)
	}
	for _, name := range accs {
		data, err := defaults.ReadAccessory(name)
		if err != nil {
			t.Fatalf("ReadAccessory(%q): %v", name, err)
		}
		if len(data) < 100 {
			t.Fatalf("ReadAccessory(%q) unexpectedly small (%d bytes)", name, len(data))
		}
	}

	key := defaults.BuiltinKey("avatar.svg")
	if key != "@default~avatar.svg" {
		t.Fatalf("BuiltinKey = %q, want @default~avatar.svg", key)
	}
	if parsed, ok := defaults.ParseBuiltinKey(`C:\Users\streamer\Documents\SVGTuber\@default~avatar.svg`); !ok || parsed != "avatar.svg" {
		t.Fatalf("ParseBuiltinKey full Windows path = (%q, %v), want (avatar.svg, true)", parsed, ok)
	}
	if lbl := defaults.FormatDisplayLabel(key); lbl != "avatar.svg (default)" {
		t.Fatalf("FormatDisplayLabel(%q) = %q, want 'avatar.svg (default)'", key, lbl)
	}
	if lbl := defaults.FormatDisplayLabel("avatar.svg"); lbl != "avatar.svg" {
		t.Fatalf("FormatDisplayLabel(user file) = %q, want 'avatar.svg'", lbl)
	}
}

func TestSeedWorkspacePreservesUserEdits(t *testing.T) {
	wsDir := t.TempDir()
	if err := defaults.SeedWorkspace(wsDir); err != nil {
		t.Fatalf("SeedWorkspace(initial): %v", err)
	}

	avatarPath := filepath.Join(wsDir, defaults.DefaultAvatarName)
	if _, err := os.Stat(avatarPath); err != nil {
		t.Fatalf("expected seeded avatar.svg at %s: %v", avatarPath, err)
	}
	accPath := filepath.Join(wsDir, "accessories", "sunglasses.svg")
	if _, err := os.Stat(accPath); err != nil {
		t.Fatalf("expected seeded sunglasses.svg at %s: %v", accPath, err)
	}

	// Simulate user customizing avatar.svg and sunglasses.svg
	customAvatar := []byte("<svg id='user-custom-avatar'/>")
	if err := os.WriteFile(avatarPath, customAvatar, 0o644); err != nil {
		t.Fatalf("write custom avatar: %v", err)
	}
	customAcc := []byte("<svg id='user-custom-acc'/>")
	if err := os.WriteFile(accPath, customAcc, 0o644); err != nil {
		t.Fatalf("write custom acc: %v", err)
	}

	// Re-seeding must never overwrite user files
	if err := defaults.SeedWorkspace(wsDir); err != nil {
		t.Fatalf("SeedWorkspace(second): %v", err)
	}
	gotAvatar, err := os.ReadFile(avatarPath)
	if err != nil {
		t.Fatalf("read custom avatar: %v", err)
	}
	if string(gotAvatar) != string(customAvatar) {
		t.Fatalf("SeedWorkspace overwrote user avatar.svg: got %q", string(gotAvatar))
	}
	gotAcc, err := os.ReadFile(accPath)
	if err != nil {
		t.Fatalf("read custom acc: %v", err)
	}
	if string(gotAcc) != string(customAcc) {
		t.Fatalf("SeedWorkspace overwrote user sunglasses.svg: got %q", string(gotAcc))
	}
}

func TestFlagshipDefaultAvatarRigValidation(t *testing.T) {
	wsDir := t.TempDir()
	if err := defaults.SeedWorkspace(wsDir); err != nil {
		t.Fatalf("SeedWorkspace: %v", err)
	}
	avatarPath := filepath.Join(wsDir, defaults.DefaultAvatarName)

	report, err := mcp.ValidateSVGRig(avatarPath)
	if err != nil {
		t.Fatalf("ValidateSVGRig: %v", err)
	}
	if !report.IsValid {
		t.Fatalf("flagship avatar failed rig validation: %+v", report)
	}
	if len(report.Issues) > 0 {
		t.Fatalf("expected 0 validation errors/warnings on flagship avatar, got %+v", report.Issues)
	}
	if report.RiggedElements < 28 {
		t.Fatalf("expected rich flagship rig (>=28 rigged groups), got %d", report.RiggedElements)
	}

	raw, err := defaults.ReadAvatar(defaults.DefaultAvatarName)
	if err != nil {
		t.Fatalf("ReadAvatar: %v", err)
	}
	rigDef, err := rig.DefaultParser.Parse(raw)
	if err != nil {
		t.Fatalf("Parse flagship rig: %v", err)
	}
	exprs := server.ExtractExpressionsFromRig(rigDef)
	for _, want := range []string{"blush", "angry", "sweat", "sparkle"} {
		if !slices.Contains(exprs, want) {
			t.Errorf("expected flagship avatar expression %q in %v", want, exprs)
		}
	}
	if len(exprs) != 4 {
		t.Errorf("expected exactly 4 custom expressions (no leaked built-ins), got %v", exprs)
	}
}
