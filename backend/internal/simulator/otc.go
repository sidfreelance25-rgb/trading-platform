package simulator

const (
	otcSource                  = "synthetic_otc"
	otcModelVersion            = "otc-v1"
	otcScale                   = 10_000
	otcCalibratedVersion       = "otc-v2"
	otcTransitionSeconds int64 = 24 * 60 * 60
	otcSwingBPS                = 100
)

// otc-v1 uses bounded integer arithmetic throughout. Each tick is a function
// of just the instrument and Unix second, so history can seek without replay.
func (i instrument) otcPrice(second int64) int64 {
	seed := mixPriceSeed(uint64(i.Base))
	longDrift := otcPath(seed^1, second, 5400) * 3000 / otcScale
	shortDrift := otcPath(seed^2, second, 900) * 2000 / otcScale
	regime := otcRegime(seed^3, second) * 1800 / otcScale
	volatility := 425 + otcPath(seed^4, second, 110)*325/otcScale
	variation := otcPath(seed^5, second, 9) + otcPath(seed^6, second, 4)/3 + otcSigned(otcDraw(seed^7, second))/8
	offset := longDrift + shortDrift + regime + variation*volatility/otcScale + otcShock(seed^8, second)
	base, swing := i.otcRange(second)
	price := base + swing*offset/otcScale
	return (price + i.PriceStep/2) / i.PriceStep * i.PriceStep
}

// A smoothstep blend keeps the old curve before the boundary and removes any
// step in price or trend at either end of the transition. The original seed is
// retained so the noise and regime do not jump when the reference changes.
func (i instrument) otcRange(second int64) (base, swing int64) {
	if i.reference == 0 || second <= i.calibrationStart {
		return i.Base, i.Swing
	}
	newSwing := i.reference * otcSwingBPS / otcScale
	elapsed := min(second-i.calibrationStart, otcTransitionSeconds)
	// Use millionths during the blend so fast ticks remain close to the old pace.
	const weightScale = 1_000_000
	t := elapsed * weightScale / otcTransitionSeconds
	weight := t * t * (3*weightScale - 2*t) / (weightScale * weightScale)
	return i.Base + (i.reference-i.Base)*weight/weightScale,
		i.Swing + (newSwing-i.Swing)*weight/weightScale
}

func otcPath(seed uint64, second, spacing int64) int64 {
	index, elapsed, duration := otcSegment(seed, second, spacing)
	return otcInterpolate(seed, index, elapsed, duration)
}

func otcRegime(seed uint64, second int64) int64 {
	index, elapsed, duration := otcSegment(seed, second, 180)
	if otcDraw(seed^0xa5a5a5a5a5a5a5a5, index)%3 == 0 {
		// A range holds the drift near its midpoint for the central third.
		// Both approaches meet the same anchors as the trending phases.
		switch phase := elapsed * 3; {
		case phase < duration:
			elapsed, duration = phase, 2*duration
		case phase < 2*duration:
			elapsed, duration = 1, 2
		default:
			elapsed, duration = phase-duration, 2*duration
		}
	}
	return otcInterpolate(seed, index, elapsed, duration)
}

func otcInterpolate(seed uint64, index, elapsed, duration int64) int64 {
	left := otcSigned(otcDraw(seed, index))
	right := otcSigned(otcDraw(seed, index+1))
	return left + (right-left)*elapsed/duration
}

// Jitter anchor times within each bucket so phase changes do not follow a
// regular cadence. Each anchor belongs to exactly one bucket.
func otcSegment(seed uint64, second, spacing int64) (index, elapsed, duration int64) {
	index, elapsed = otcBucket(second, spacing)
	timeSeed := seed ^ 0xd1b54a32d192ed03
	width := uint64(spacing/3 + 1)
	left := int64(otcDraw(timeSeed, index) % width)
	if elapsed < left {
		index--
		elapsed += spacing
		left = int64(otcDraw(timeSeed, index) % width)
	}
	right := int64(otcDraw(timeSeed, index+1) % width)
	return index, elapsed - left, spacing + right - left
}

func otcShock(seed uint64, second int64) int64 {
	index, elapsed := otcBucket(second, 210)
	draw := otcDraw(seed, index)
	if draw%4 != 0 {
		return 0
	}
	start := 12 + int64((draw>>2)%151)
	duration := 12 + int64((draw>>10)%25)
	age := elapsed - start
	if age < 0 || age >= duration {
		return 0
	}
	amplitude := 850 + int64((draw>>24)%951)
	if draw>>63 == 0 {
		amplitude = -amplitude
	}
	remaining := duration - age
	return amplitude * remaining * remaining / (duration * duration)
}

func otcBucket(second, spacing int64) (index, elapsed int64) {
	index, elapsed = second/spacing, second%spacing
	if elapsed < 0 {
		index--
		elapsed += spacing
	}
	return index, elapsed
}

func otcDraw(seed uint64, index int64) uint64 {
	return mixPriceSeed(seed ^ uint64(index)*0x9e3779b97f4a7c15)
}

func otcSigned(draw uint64) int64 {
	return int64(draw%(2*otcScale+1)) - otcScale
}

func mixPriceSeed(value uint64) uint64 {
	value = (value ^ (value >> 30)) * 0xbf58476d1ce4e5b9
	value = (value ^ (value >> 27)) * 0x94d049bb133111eb
	return value ^ (value >> 31)
}
