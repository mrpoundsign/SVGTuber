package tracking

import (
	"math"
)

const twoPi = 2.0 * math.Pi

// LowPassFilter implements a first-order exponential smoothing filter.
type LowPassFilter struct {
	hatX        float64
	initialized bool
}

func (l *LowPassFilter) Filter(x, alpha float64) float64 {
	if !l.initialized {
		l.hatX = x
		l.initialized = true
		return x
	}
	l.hatX = alpha*x + (1.0-alpha)*l.hatX
	return l.hatX
}

func (l *LowPassFilter) Last() float64 {
	return l.hatX
}

func (l *LowPassFilter) Reset() {
	l.initialized = false
	l.hatX = 0
}

// OneEuroFilter implements the 1€ filter algorithm (Casiez et al., CHI 2012).
// It reduces jitter at low speeds while maintaining near-zero lag during rapid motions.
type OneEuroFilter struct {
	minCutoff float64 // Minimum cutoff frequency in Hz (jitter reduction at rest)
	beta      float64 // Speed coefficient (lag reduction during motion)
	dCutoff   float64 // Cutoff frequency for derivative in Hz
	xFilter   LowPassFilter
	dxFilter  LowPassFilter
	lastTime  float64
}

// NewOneEuroFilter constructs a OneEuroFilter with specified parameters.
func NewOneEuroFilter(minCutoff, beta, dCutoff float64) *OneEuroFilter {
	return &OneEuroFilter{
		minCutoff: minCutoff,
		beta:      beta,
		dCutoff:   dCutoff,
	}
}

// DefaultOneEuroFilter creates a filter tuned for head pose and facial landmarks.
func DefaultOneEuroFilter() *OneEuroFilter {
	return NewOneEuroFilter(1.0, 0.007, 1.0)
}

func alpha(rate, cutoff float64) float64 {
	tau := 1.0 / (twoPi * cutoff)
	te := 1.0 / rate
	return 1.0 / (1.0 + tau/te)
}

// Filter updates the filter with a new observation x at timestamp t (in seconds or ms).
func (f *OneEuroFilter) Filter(x, timestamp float64) float64 {
	if f.lastTime == 0 || timestamp <= f.lastTime {
		f.lastTime = timestamp
		return f.xFilter.Filter(x, 1.0)
	}

	dt := timestamp - f.lastTime
	f.lastTime = timestamp
	if dt <= 0 {
		return f.xFilter.Last()
	}

	rate := 1.0 / dt

	// Estimate derivative (speed)
	var dx float64
	if f.xFilter.initialized {
		dx = (x - f.xFilter.Last()) * rate
	}
	edx := f.dxFilter.Filter(dx, alpha(rate, f.dCutoff))

	// Adaptive cutoff frequency based on speed
	cutoff := f.minCutoff + f.beta*math.Abs(edx)

	return f.xFilter.Filter(x, alpha(rate, cutoff))
}

// Reset clears the filter state.
func (f *OneEuroFilter) Reset() {
	f.lastTime = 0
	f.xFilter.Reset()
	f.dxFilter.Reset()
}

// PoseFilter maintains a bank of 1€ filters for full facial pose and expression parameters.
type PoseFilter struct {
	yaw         *OneEuroFilter
	pitch       *OneEuroFilter
	roll        *OneEuroFilter
	x           *OneEuroFilter
	y           *OneEuroFilter
	z           *OneEuroFilter
	eyeX        *OneEuroFilter
	eyeY        *OneEuroFilter
	blinkL      *OneEuroFilter
	blinkR      *OneEuroFilter
	mouthOpen   *OneEuroFilter
	smile       *OneEuroFilter
	browUp      *OneEuroFilter
	browL       *OneEuroFilter
	browR       *OneEuroFilter
	cheekPuff   *OneEuroFilter
	mouthPucker *OneEuroFilter
	tongueOut   *OneEuroFilter
	frown       *OneEuroFilter
	jawX        *OneEuroFilter
	noseSneer   *OneEuroFilter
	eyeSquintL  *OneEuroFilter
	eyeSquintR  *OneEuroFilter
	audioPitch  *OneEuroFilter
	visemeA     *OneEuroFilter
	visemeI     *OneEuroFilter
	visemeU     *OneEuroFilter
	visemeE     *OneEuroFilter
	visemeO     *OneEuroFilter
}

// NewPoseFilter initializes a full set of 1€ filters tuned for physical units:
// degree-space head rotations use calm resting minCutoff (0.80 Hz) with moderate speed beta (0.012)
// so resting landmark noise and profile PnP spikes stay smooth while normal turns remain responsive,
// and normalized [0..1] blendshapes use unit-matched beta (0.25-0.50) for snappy expressions/syllables.
func NewPoseFilter() *PoseFilter {
	pf := &PoseFilter{
		yaw:         NewOneEuroFilter(0.80, 0.012, 1.0),
		pitch:       NewOneEuroFilter(0.80, 0.012, 1.0),
		roll:        NewOneEuroFilter(0.80, 0.012, 1.0),
		x:           NewOneEuroFilter(0.75, 0.25, 1.0),
		y:           NewOneEuroFilter(0.75, 0.25, 1.0),
		z:           NewOneEuroFilter(0.75, 0.25, 1.0),
		eyeX:        NewOneEuroFilter(1.0, 0.30, 1.0),
		eyeY:        NewOneEuroFilter(1.0, 0.30, 1.0),
		blinkL:      NewOneEuroFilter(1.6, 0.50, 1.0),
		blinkR:      NewOneEuroFilter(1.6, 0.50, 1.0),
		mouthOpen:   NewOneEuroFilter(1.1, 0.35, 1.0),
		smile:       NewOneEuroFilter(0.90, 0.25, 1.0),
		browUp:      NewOneEuroFilter(0.95, 0.25, 1.0),
		browL:       NewOneEuroFilter(1.0, 0.30, 1.0),
		browR:       NewOneEuroFilter(1.0, 0.30, 1.0),
		cheekPuff:   NewOneEuroFilter(1.0, 0.25, 1.0),
		mouthPucker: NewOneEuroFilter(1.0, 0.25, 1.0),
		tongueOut:   NewOneEuroFilter(1.4, 0.40, 1.0),
		frown:       NewOneEuroFilter(0.90, 0.25, 1.0),
		jawX:        NewOneEuroFilter(1.0, 0.30, 1.0),
		noseSneer:   NewOneEuroFilter(1.0, 0.25, 1.0),
		eyeSquintL:  NewOneEuroFilter(1.0, 0.25, 1.0),
		eyeSquintR:  NewOneEuroFilter(1.0, 0.25, 1.0),
		audioPitch:  NewOneEuroFilter(1.1, 0.25, 1.0),
		visemeA:     NewOneEuroFilter(1.6, 0.45, 1.0),
		visemeI:     NewOneEuroFilter(1.6, 0.45, 1.0),
		visemeU:     NewOneEuroFilter(1.6, 0.45, 1.0),
		visemeE:     NewOneEuroFilter(1.6, 0.45, 1.0),
		visemeO:     NewOneEuroFilter(1.6, 0.45, 1.0),
	}
	return pf
}

// SetPoseSmoothing adjusts filter resting cutoff frequencies according to the user's PoseSmoothing
// strength multiplier (1.0 = default balanced, >1.0 = calmer/smoother, <1.0 = rawer/snappier).
func (pf *PoseFilter) SetPoseSmoothing(poseSmoothing float64) {
	if poseSmoothing <= 0 || math.IsNaN(poseSmoothing) {
		poseSmoothing = 1.0
	}
	s := math.Max(0.15, math.Min(5.0, poseSmoothing))
	exprS := math.Sqrt(s)

	pf.yaw.minCutoff = 0.80 / s
	pf.pitch.minCutoff = 0.80 / s
	pf.roll.minCutoff = 0.80 / s
	pf.x.minCutoff = 0.75 / s
	pf.y.minCutoff = 0.75 / s
	pf.z.minCutoff = 0.75 / s

	pf.eyeX.minCutoff = 1.0 / exprS
	pf.eyeY.minCutoff = 1.0 / exprS
	pf.smile.minCutoff = 0.90 / exprS
	pf.browUp.minCutoff = 0.95 / exprS
	pf.browL.minCutoff = 1.0 / exprS
	pf.browR.minCutoff = 1.0 / exprS
	pf.frown.minCutoff = 0.90 / exprS
	pf.jawX.minCutoff = 1.0 / exprS
}

// Reset clears all filters in the bank.
func (pf *PoseFilter) Reset() {
	pf.yaw.Reset()
	pf.pitch.Reset()
	pf.roll.Reset()
	pf.x.Reset()
	pf.y.Reset()
	pf.z.Reset()
	pf.eyeX.Reset()
	pf.eyeY.Reset()
	pf.blinkL.Reset()
	pf.blinkR.Reset()
	pf.mouthOpen.Reset()
	pf.smile.Reset()
	pf.browUp.Reset()
	pf.browL.Reset()
	pf.browR.Reset()
	pf.cheekPuff.Reset()
	pf.mouthPucker.Reset()
	pf.tongueOut.Reset()
	pf.frown.Reset()
	pf.jawX.Reset()
	pf.noseSneer.Reset()
	pf.eyeSquintL.Reset()
	pf.eyeSquintR.Reset()
	pf.audioPitch.Reset()
	pf.visemeA.Reset()
	pf.visemeI.Reset()
	pf.visemeU.Reset()
	pf.visemeE.Reset()
	pf.visemeO.Reset()
}
