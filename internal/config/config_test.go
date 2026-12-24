package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestConfigPath_PlatformSpecific(t *testing.T) {
	mgr, err := NewManager()
	if err != nil {
		t.Fatalf("NewManager failed: %v", err)
	}

	path, err := mgr.ConfigPath()
	if err != nil {
		t.Fatalf("ConfigPath failed: %v", err)
	}

	expectedSub := filepath.Join("com.github", "mrpoundsign.svgtuber", "settings.json")
	if !strings.HasSuffix(path, expectedSub) {
		t.Errorf("Expected path to end with %q, got %q", expectedSub, path)
	}
}

func TestConfigManager_SaveAndLoad(t *testing.T) {
	tmpDir := t.TempDir()
	cfgPath := filepath.Join(tmpDir, "com.github", "mrpoundsign.svgtuber", "settings.json")

	mgr, err := NewManager(cfgPath)
	if err != nil {
		t.Fatalf("NewManager with custom path failed: %v", err)
	}

	initial := mgr.Get()
	if initial.Tracking.MouthGain != 1.4 {
		t.Errorf("Expected default MouthGain 1.4, got %f", initial.Tracking.MouthGain)
	}

	// Update settings
	updated := initial
	updated.Tracking.MouthGain = 2.2
	updated.Tracking.MouthThreshold = 0.05
	updated.Tracking.YawMultiplier = 1.3
	updated.Audio.Mode = "audio"
	updated.Audio.MicGain = 2.0

	if err := mgr.Update(updated); err != nil {
		t.Fatalf("Update failed: %v", err)
	}

	// Verify file was written
	if _, err := os.Stat(cfgPath); os.IsNotExist(err) {
		t.Fatalf("Expected settings file to exist at %s", cfgPath)
	}

	// Reload in a fresh manager instance
	mgr2, err := NewManager(cfgPath)
	if err != nil {
		t.Fatalf("NewManager reload failed: %v", err)
	}

	loaded := mgr2.Get()
	if loaded.Tracking.MouthGain != 2.2 {
		t.Errorf("Expected reloaded MouthGain 2.2, got %f", loaded.Tracking.MouthGain)
	}
	if loaded.Tracking.MouthThreshold != 0.05 {
		t.Errorf("Expected reloaded MouthThreshold 0.05, got %f", loaded.Tracking.MouthThreshold)
	}
	if loaded.Tracking.YawMultiplier != 1.3 {
		t.Errorf("Expected reloaded YawMultiplier 1.3, got %f", loaded.Tracking.YawMultiplier)
	}
	if loaded.Audio.Mode != "audio" {
		t.Errorf("Expected reloaded Audio.Mode 'audio', got %q", loaded.Audio.Mode)
	}
	if loaded.Audio.MicGain != 2.0 {
		t.Errorf("Expected reloaded Audio.MicGain 2.0, got %f", loaded.Audio.MicGain)
	}

	// Set and test AvatarPath
	testAvatarPath := filepath.Join(tmpDir, "my_avatar.svg")
	if err := mgr2.SetAvatarPath(testAvatarPath); err != nil {
		t.Fatalf("SetAvatarPath failed: %v", err)
	}
	if filepath.Clean(mgr2.GetAvatarPath()) != filepath.Clean(testAvatarPath) {
		t.Errorf("Expected AvatarPath %q, got %q", testAvatarPath, mgr2.GetAvatarPath())
	}

	// Reset
	reset, err := mgr2.Reset()
	if err != nil {
		t.Fatalf("Reset failed: %v", err)
	}
	if reset.Tracking.MouthGain != 1.4 {
		t.Errorf("Expected reset MouthGain 1.4, got %f", reset.Tracking.MouthGain)
	}
	if filepath.Clean(reset.AvatarPath) != filepath.Clean(testAvatarPath) {
		t.Errorf("Expected AvatarPath to be preserved after reset, got %q", reset.AvatarPath)
	}
}

func TestConfig_AutoUpgrade(t *testing.T) {
	tmpDir := t.TempDir()
	cfgPath := filepath.Join(tmpDir, "settings.json")

	// Write legacy v1 config JSON with only avatarPath
	v1JSON := `{
		"version": 1,
		"avatarPath": "/home/user/stream/avatar.svg",
		"tracking": { "mouthGain": 1.5 }
	}`
	if err := os.WriteFile(cfgPath, []byte(v1JSON), 0644); err != nil {
		t.Fatalf("Failed to write v1 config: %v", err)
	}

	mgr, err := NewManager(cfgPath)
	if err != nil {
		t.Fatalf("NewManager failed to load v1 config: %v", err)
	}

	settings := mgr.Get()
	if settings.Version != 3 {
		t.Errorf("Expected auto-upgraded Version 3, got %d", settings.Version)
	}
	if !settings.Tracking.PerspectiveSkewEnabled {
		t.Errorf("Expected PerspectiveSkewEnabled to be enabled on upgrade to Version 3")
	}
	if filepath.Clean(settings.AvatarDir) != filepath.Clean("/home/user/stream") {
		t.Errorf("Expected AvatarDir %q, got %q", filepath.Clean("/home/user/stream"), settings.AvatarDir)
	}
	if settings.CurrentAvatar != "avatar.svg" {
		t.Errorf("Expected CurrentAvatar 'avatar.svg', got %q", settings.CurrentAvatar)
	}

	// Verify file on disk was upgraded, and explicit opt-out in v3 persists across reloads
	mgrReloaded, err := NewManager(cfgPath)
	if err != nil {
		t.Fatalf("Reloading upgraded config failed: %v", err)
	}
	if mgrReloaded.Get().Version != 3 {
		t.Errorf("Expected disk file to have Version 3, got %d", mgrReloaded.Get().Version)
	}
	optedOut := mgrReloaded.Get()
	optedOut.Tracking.PerspectiveSkewEnabled = false
	optedOut.Tracking.FacingYaw = -22.5
	if err := mgrReloaded.Update(optedOut); err != nil {
		t.Fatalf("Update failed: %v", err)
	}
	mgrOptOut, err := NewManager(cfgPath)
	if err != nil {
		t.Fatalf("Reloading opted-out v3 config failed: %v", err)
	}
	if mgrOptOut.Get().Tracking.PerspectiveSkewEnabled {
		t.Errorf("Expected explicit v3 PerspectiveSkewEnabled=false to persist across reloads")
	}
	if mgrOptOut.Get().Tracking.FacingYaw != -22.5 {
		t.Errorf("Expected FacingYaw=-22.5 to persist across reloads, got %v", mgrOptOut.Get().Tracking.FacingYaw)
	}

	// Verify out-of-range FacingYaw values are clamped to [-35, 35] on update and reload
	clampedHigh := mgrOptOut.Get()
	clampedHigh.Tracking.FacingYaw = 99
	if err := mgrOptOut.Update(clampedHigh); err != nil {
		t.Fatalf("Update (high FacingYaw) failed: %v", err)
	}
	if got := mgrOptOut.Get().Tracking.FacingYaw; got != 35 {
		t.Errorf("Expected FacingYaw clamped to 35, got %v", got)
	}

	clampedLow := mgrOptOut.Get()
	clampedLow.Tracking.FacingYaw = -99
	if err := mgrOptOut.Update(clampedLow); err != nil {
		t.Fatalf("Update (low FacingYaw) failed: %v", err)
	}
	mgrClampReload, err := NewManager(cfgPath)
	if err != nil {
		t.Fatalf("Reloading clamped config failed: %v", err)
	}
	if got := mgrClampReload.Get().Tracking.FacingYaw; got != -35 {
		t.Errorf("Expected FacingYaw clamped to -35 after reload, got %v", got)
	}
}

func TestScanAvatarDir(t *testing.T) {
	tmpDir := t.TempDir()

	// Create structure:
	// tmpDir/
	//   root.svg
	//   notes.txt
	//   outfits/
	//     casual.svg
	//     formal.SVG
	//   .hidden/
	//     secret.svg
	_ = os.WriteFile(filepath.Join(tmpDir, "root.svg"), []byte("<svg/>"), 0644)
	_ = os.WriteFile(filepath.Join(tmpDir, "notes.txt"), []byte("text"), 0644)

	outfitsDir := filepath.Join(tmpDir, "outfits")
	_ = os.MkdirAll(outfitsDir, 0755)
	_ = os.WriteFile(filepath.Join(outfitsDir, "casual.svg"), []byte("<svg/>"), 0644)
	_ = os.WriteFile(filepath.Join(outfitsDir, "formal.SVG"), []byte("<svg/>"), 0644)

	hiddenDir := filepath.Join(tmpDir, ".hidden")
	_ = os.MkdirAll(hiddenDir, 0755)
	_ = os.WriteFile(filepath.Join(hiddenDir, "secret.svg"), []byte("<svg/>"), 0644)

	accDir := filepath.Join(tmpDir, "accessories")
	_ = os.MkdirAll(accDir, 0755)
	_ = os.WriteFile(filepath.Join(accDir, "sunglasses.svg"), []byte("<svg/>"), 0644)
	_ = os.WriteFile(filepath.Join(accDir, "cat_ears.svg"), []byte("<svg/>"), 0644)

	results, err := ScanAvatarDir(tmpDir)
	if err != nil {
		t.Fatalf("ScanAvatarDir failed: %v", err)
	}

	// Must NOT include accessories/sunglasses.svg or accessories/cat_ears.svg
	expected := []string{"outfits/casual.svg", "outfits/formal.SVG", "root.svg"}
	if len(results) != len(expected) {
		t.Fatalf("Expected %d avatars, got %d: %v", len(expected), len(results), results)
	}
	for i, exp := range expected {
		if results[i] != exp {
			t.Errorf("Result [%d]: expected %q, got %q", i, exp, results[i])
		}
	}

	// ScanAccessoryDir on accDir should find accessories
	accResults, err := ScanAccessoryDir(accDir)
	if err != nil {
		t.Fatalf("ScanAccessoryDir failed: %v", err)
	}
	expectedAccs := []string{"cat_ears.svg", "sunglasses.svg"}
	if len(accResults) != len(expectedAccs) {
		t.Fatalf("Expected %d accessories, got %d: %v", len(expectedAccs), len(accResults), accResults)
	}
	for i, exp := range expectedAccs {
		if accResults[i] != exp {
			t.Errorf("Accessory [%d]: expected %q, got %q", i, exp, accResults[i])
		}
	}
}

func TestAccessoryManagement(t *testing.T) {
	tmpDir := t.TempDir()
	cfgPath := filepath.Join(tmpDir, "settings.json")

	mgr, err := NewManager(cfgPath)
	if err != nil {
		t.Fatalf("NewManager failed: %v", err)
	}

	acc := AccessoryConfig{
		ID:       "sunglasses",
		File:     "sunglasses.svg",
		Name:     "Cool Shades",
		Target:   "layer_head",
		X:        10,
		Y:        20,
		ScaleX:   1.2,
		ScaleY:   1.2,
		Rotation: 5,
		Order:    "front",
		Enabled:  false,
	}

	if err := mgr.SetAccessory(acc); err != nil {
		t.Fatalf("SetAccessory failed: %v", err)
	}

	list := mgr.GetAccessories()
	if len(list) != 1 {
		t.Fatalf("Expected 1 accessory, got %d", len(list))
	}
	if list[0].ID != "sunglasses" || list[0].ScaleX != 1.2 {
		t.Errorf("Unexpected accessory values: %+v", list[0])
	}

	// Toggle accessory
	newState, err := mgr.ToggleAccessory("sunglasses")
	if err != nil {
		t.Fatalf("ToggleAccessory failed: %v", err)
	}
	if !newState {
		t.Errorf("Expected enabled state to be true after toggle")
	}

	// Verify persistence
	mgr2, err := NewManager(cfgPath)
	if err != nil {
		t.Fatalf("Reload failed: %v", err)
	}
	list2 := mgr2.GetAccessories()
	if len(list2) != 1 || !list2[0].Enabled {
		t.Errorf("Persisted accessory mismatch: %+v", list2)
	}

	// Remove accessory
	if err := mgr.RemoveAccessory("sunglasses"); err != nil {
		t.Fatalf("RemoveAccessory failed: %v", err)
	}
	if len(mgr.GetAccessories()) != 0 {
		t.Errorf("Expected 0 accessories after removal")
	}
}

func TestManager_PerAvatarAccessories(t *testing.T) {
	tmpDir := t.TempDir()
	cfgPath := filepath.Join(tmpDir, "settings.json")

	mgr, err := NewManager(cfgPath)
	if err != nil {
		t.Fatalf("NewManager failed: %v", err)
	}

	avatar1 := "nana.svg"
	avatar2 := "robots/bot.svg"

	if err := mgr.SetActiveAvatar(avatar1); err != nil {
		t.Fatalf("SetActiveAvatar failed: %v", err)
	}

	// Add accessory to avatar 1
	acc1 := AccessoryConfig{
		ID:         "cat_ears",
		File:       "cat_ears.svg",
		Name:       "Cat Ears",
		Target:     "layer_head",
		Expression: "blush",
		Enabled:    true,
	}
	if err := mgr.SetAccessoryForAvatar(avatar1, acc1); err != nil {
		t.Fatalf("SetAccessoryForAvatar failed: %v", err)
	}

	// Add different accessory to avatar 2
	acc2 := AccessoryConfig{
		ID:         "sweat",
		File:       "sweat_drop.svg",
		Name:       "Sweat Drop",
		Target:     "Head",
		Expression: "isSweat",
		Enabled:    true,
	}
	if err := mgr.SetAccessoryForAvatar(avatar2, acc2); err != nil {
		t.Fatalf("SetAccessoryForAvatar failed: %v", err)
	}

	// Verify avatar 1 has cat_ears
	a1List := mgr.GetAccessoriesForAvatar(avatar1)
	if len(a1List) != 1 || a1List[0].ID != "cat_ears" || a1List[0].Expression != "blush" {
		t.Fatalf("Avatar 1 accessories mismatch: %+v", a1List)
	}

	// Verify avatar 2 has sweat
	a2List := mgr.GetAccessoriesForAvatar(avatar2)
	if len(a2List) != 1 || a2List[0].ID != "sweat" || a2List[0].Expression != "isSweat" {
		t.Fatalf("Avatar 2 accessories mismatch: %+v", a2List)
	}

	// Verify GetAccessories() reflects active avatar (avatar1)
	activeList := mgr.GetAccessories()
	if len(activeList) != 1 || activeList[0].ID != "cat_ears" {
		t.Fatalf("Active avatar accessories mismatch: %+v", activeList)
	}

	// Switch active avatar to avatar2
	if err := mgr.SetActiveAvatar(avatar2); err != nil {
		t.Fatalf("SetActiveAvatar failed: %v", err)
	}
	activeList2 := mgr.GetAccessories()
	if len(activeList2) != 1 || activeList2[0].ID != "sweat" {
		t.Fatalf("Switched active avatar accessories mismatch: %+v", activeList2)
	}

	// Reload from disk and verify persistence across avatars
	mgrReloaded, err := NewManager(cfgPath)
	if err != nil {
		t.Fatalf("Reload failed: %v", err)
	}
	a1Reloaded := mgrReloaded.GetAccessoriesForAvatar(avatar1)
	if len(a1Reloaded) != 1 || a1Reloaded[0].ID != "cat_ears" || a1Reloaded[0].Expression != "blush" {
		t.Fatalf("Reloaded avatar 1 accessories mismatch: %+v", a1Reloaded)
	}
	a2Reloaded := mgrReloaded.GetAccessoriesForAvatar(avatar2)
	if len(a2Reloaded) != 1 || a2Reloaded[0].ID != "sweat" || a2Reloaded[0].Expression != "isSweat" {
		t.Fatalf("Reloaded avatar 2 accessories mismatch: %+v", a2Reloaded)
	}
}

func TestConfigManager_UpdatePreservesAccessories(t *testing.T) {
	tmpDir := t.TempDir()
	cfgPath := filepath.Join(tmpDir, "settings.json")

	mgr, err := NewManager(cfgPath)
	if err != nil {
		t.Fatalf("NewManager failed: %v", err)
	}

	avatar := "test.svg"
	if err := mgr.SetActiveAvatar(avatar); err != nil {
		t.Fatalf("SetActiveAvatar failed: %v", err)
	}

	acc := AccessoryConfig{
		ID:      "shades",
		File:    "shades.svg",
		Target:  "layer_head",
		Enabled: true,
	}
	if err := mgr.SetAccessoryForAvatar(avatar, acc); err != nil {
		t.Fatalf("SetAccessoryForAvatar failed: %v", err)
	}

	// Verify accessory exists before Update
	before := mgr.GetAccessoriesForAvatar(avatar)
	if len(before) != 1 || before[0].ID != "shades" {
		t.Fatalf("Expected 1 accessory before update, got: %+v", before)
	}

	// Simulate frontend updating tracking sliders (which sends Settings with empty/nil accessories)
	sliderUpdate := Settings{
		Version: 2,
		Tracking: TrackingSettings{
			MouthGain: 2.5,
		},
	}
	if err := mgr.Update(sliderUpdate); err != nil {
		t.Fatalf("Update failed: %v", err)
	}

	// Verify accessory was NOT wiped
	after := mgr.GetAccessoriesForAvatar(avatar)
	if len(after) != 1 || after[0].ID != "shades" {
		t.Fatalf("Update wiped accessories! Expected 1 accessory, got: %+v", after)
	}

	// Reload from disk and verify persistence
	mgrReloaded, err := NewManager(cfgPath)
	if err != nil {
		t.Fatalf("NewManager reload failed: %v", err)
	}
	afterReload := mgrReloaded.GetAccessoriesForAvatar(avatar)
	if len(afterReload) != 1 || afterReload[0].ID != "shades" {
		t.Fatalf("Reloaded config missing accessories! Got: %+v", afterReload)
	}

	// Verify Reset also preserves accessories
	if _, err := mgr.Reset(); err != nil {
		t.Fatalf("Reset failed: %v", err)
	}
	afterReset := mgr.GetAccessoriesForAvatar(avatar)
	if len(afterReset) != 1 || afterReset[0].ID != "shades" {
		t.Fatalf("Reset wiped accessories! Got: %+v", afterReset)
	}
}

func TestConfig_BlinkStabilizationDefaultsAndPersistence(t *testing.T) {
	tmpDir := t.TempDir()
	cfgPath := filepath.Join(tmpDir, "config.json")

	mgr, err := NewManager(cfgPath)
	if err != nil {
		t.Fatalf("NewManager failed: %v", err)
	}

	got := mgr.Get()
	if !got.Tracking.StabilizeBlink {
		t.Errorf("Expected default StabilizeBlink=true, got false")
	}
	if got.Tracking.BlinkMaxHeadYaw != 25.0 {
		t.Errorf("Expected default BlinkMaxHeadYaw=25.0, got %v", got.Tracking.BlinkMaxHeadYaw)
	}

	// Persist custom values including StabilizeBlink=false and reload
	got.Tracking.StabilizeBlink = false
	got.Tracking.BlinkMaxHeadYaw = 32.0
	if err := mgr.Update(got); err != nil {
		t.Fatalf("Update failed: %v", err)
	}

	mgr2, err := NewManager(cfgPath)
	if err != nil {
		t.Fatalf("NewManager reload failed: %v", err)
	}
	reloaded := mgr2.Get()
	if reloaded.Tracking.StabilizeBlink {
		t.Errorf("Expected persisted StabilizeBlink=false, got true")
	}
	if reloaded.Tracking.BlinkMaxHeadYaw != 32.0 {
		t.Errorf("Expected persisted BlinkMaxHeadYaw=32.0, got %v", reloaded.Tracking.BlinkMaxHeadYaw)
	}

	// Legacy config missing both fields should default to StabilizeBlink=true, BlinkMaxHeadYaw=25.0
	legacyPath := filepath.Join(tmpDir, "legacy.json")
	if err := os.WriteFile(legacyPath, []byte(`{"tracking":{"yawMultiplier":1.5}}`), 0644); err != nil {
		t.Fatalf("WriteFile failed: %v", err)
	}
	mgrLegacy, err := NewManager(legacyPath)
	if err != nil {
		t.Fatalf("NewManager legacy failed: %v", err)
	}
	leg := mgrLegacy.Get()
	if !leg.Tracking.StabilizeBlink {
		t.Errorf("Expected legacy fallback StabilizeBlink=true, got false")
	}
	if leg.Tracking.BlinkMaxHeadYaw != 25.0 {
		t.Errorf("Expected legacy fallback BlinkMaxHeadYaw=25.0, got %v", leg.Tracking.BlinkMaxHeadYaw)
	}
}

func TestConfig_CalibrationProfilePersistence(t *testing.T) {
	tmpDir := t.TempDir()
	cfgPath := filepath.Join(tmpDir, "config.json")

	mgr, err := NewManager(cfgPath)
	if err != nil {
		t.Fatalf("NewManager failed: %v", err)
	}

	cal := CalibrationProfile{
		Calibrated:   true,
		NeutralYaw:   -4.5,
		NeutralPitch: 6.2,
		BlinkOpenL:   0.22,
		BlinkOpenR:   0.19,
		BlinkClosedL: 0.48,
		BlinkClosedR: 0.54,
		GlareAssist:  true,
		SmileWeightL: 0.35,
		SmileWeightR: 0.65,
	}
	if err := mgr.SetCalibration(cal); err != nil {
		t.Fatalf("SetCalibration failed: %v", err)
	}

	// Partial slider update without calibration fields must preserve CalibrationProfile
	sliderUpdate := Settings{
		Version: 2,
		Tracking: TrackingSettings{
			MouthGain: 1.8,
		},
	}
	if err := mgr.Update(sliderUpdate); err != nil {
		t.Fatalf("Update failed: %v", err)
	}

	mgr2, err := NewManager(cfgPath)
	if err != nil {
		t.Fatalf("NewManager reload failed: %v", err)
	}
	got := mgr2.Get().Tracking.Calibration
	if !got.Calibrated || got.BlinkOpenL != 0.22 || got.BlinkClosedL != 0.48 || !got.GlareAssist {
		t.Errorf("Expected persisted CalibrationProfile to survive partial update and reload, got %+v", got)
	}
}




