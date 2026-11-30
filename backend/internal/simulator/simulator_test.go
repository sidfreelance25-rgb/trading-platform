package simulator

import "testing"

func TestCandleUsesOnlyTicksInItsBucket(t *testing.T) {
	i := instruments[0]
	const start = 1780000000
	atOpen := i.candle(start, 5)
	if atOpen.Open != i.price(start) || atOpen.Open != atOpen.Close || atOpen.Low != atOpen.High {
		t.Fatalf("invalid opening candle: %+v", atOpen)
	}
	last := i.candle(start+4, 5)
	if last.Time != start || last.Close != i.price(start+4) || last.Open != atOpen.Open {
		t.Fatalf("invalid completed candle: %+v", last)
	}
	for second := int64(start); second < start+5; second++ {
		if tick := i.price(second); tick < last.Low || tick > last.High {
			t.Fatalf("tick %d is outside candle range: %+v", tick, last)
		}
	}
	if next := i.candle(start+5, 5); next.Time != start+5 || next.Open != i.price(start+5) {
		t.Fatalf("invalid next candle: %+v", next)
	}
	if rerun := i.candle(start+4, 5); rerun != last {
		t.Fatalf("recomputed candle %+v differed from %+v", rerun, last)
	}
}

func TestExpiryOutcomesAndRounding(t *testing.T) {
	for _, tc := range []struct {
		direction string
		exit      int64
		outcome   string
		credit    int64
	}{
		{"UP", 101, "WIN", 180},
		{"UP", 99, "LOSS", 0},
		{"DOWN", 99, "WIN", 180},
		{"DOWN", 101, "LOSS", 0},
		{"UP", 100, "REFUND", 101},
		{"DOWN", 100, "REFUND", 101},
	} {
		p := prediction{Entry: 100, Stake: 101, PayoutBPS: 7900, Direction: tc.direction}
		if outcome, credit := result(p, tc.exit); outcome != tc.outcome || credit != tc.credit {
			t.Errorf("%s at %d: got %s/%d, want %s/%d", tc.direction, tc.exit, outcome, credit, tc.outcome, tc.credit)
		}
	}
}
