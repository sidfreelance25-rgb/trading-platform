# Trading chart

From the frontend directory run `pnpm install --frozen-lockfile` and `pnpm dev`. Open **/chart-demo** on the printed Vite URL. The demo generates quotes locally and can settle a five-second example trade. **/trade** uses the same lazy-loaded React and Apache ECharts Canvas component with the platform API. Apply backend migrations before running the live terminal.

The interval and style controls select the price view. Intervals run from 5s to 1d (5s, 10s, 15s, 30s, 1m, 2m, 3m, 5m, 10m, 15m, 30m, 1h, 4h, 1d) and the default is 1m. On mobile the three-dot button opens the candle interval grid directly. While that menu or the trades list is open, its button carries a small cross in the corner. The trades button shows how many trades are open, and hides that count at zero. Open Indicators to search the 17 trend and oscillator studies or enable tick volume. Use Settings beside a study to change its inputs and line appearance, then Apply to plot it. Pan or zoom via the chart or bottom slider. Go to live resumes following prices. Select the alarm tool and tap the price grid to arm a one-shot crossing notification. Clear alarms removes outstanding levels. The trend tool takes two taps. Drawings belong to the current chart session.

## Feed

The platform adapter loads 120 server candles and subscribes to the selected interval at 2 Hz. Load earlier pages up to the 3,000-bar window. Platform prices are scaled by 100,000. OTC volume is **tick count** derived from the deterministic sequence, in ticks per candle. Trade P/L shows the conditional net payout if the current price were the expiry price. The backend supplies the final result.

For another source pass a WebSocket URL via the MarketChart `feedUrl` prop. Use ordinary price units and Unix milliseconds for both `ts` and `t`. Send ticks as `{ts, price, seq}` with increasing sequence numbers, or send authoritative candles as `{t,o,h,l,c,v}` for the selected timeframe. In tick-only mode the component counts ticks for volume. A tick can also include an authoritative `candle` object. Configure the external URL for the chosen pair and interval. Sequence replay is supported by the built-in platform adapter.

## Measuring performance

In Chrome DevTools open **Rendering → Frame rendering stats**. Pan the slider with RSI and MACD enabled and compare frame rate on desktop and a mobile viewport. The feed updates at 2 Hz. The display frame rate during interaction is a separate measurement.

In **Performance**, record ten seconds while trading. Inspect the 100 ms timer and the `flush` / `setOption` calls in the Main track (use the Vite development server for named functions). Check their duration and the following rendering tasks: lazy update defers Canvas drawing. Compare with indicators disabled and with older history loaded. For a 60 Hz interaction, a frame has about 16.7 ms available. Reacting to a quote only recalculates the current indicator row. ECharts receives updated data arrays for changed series.

## Mobile viewport

On narrow screens the visible time window stays fixed while the live candle grows, so history never moves on a price update. When the live candle’s right edge reaches 94% of the pane, the window slides once over 650 ms and places the candle 35% of the way across. At high zoom it reserves one candle interval before the edge. The expiry marker does not trigger this slide. The slide waits while a finger is down. A floating button appears only when the latest candle is outside the window and glides back to live. Candle spacing is a whole number of CSS pixels, bodies use whole-pixel widths, and the price guides are pixel-snapped. Redraws are batched in `requestAnimationFrame` and skipped when nothing visible changed. Desktop uses the same eased leftward shift. In live view the price axis also starts adjusting when the visible price range enters the top or bottom 14% of the pane. It eases toward a padded range over about 520 ms. Reduced-motion mode applies the new bounds immediately.
