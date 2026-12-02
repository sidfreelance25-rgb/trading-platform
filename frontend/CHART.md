# Trading chart

From the frontend directory run `pnpm install --frozen-lockfile` and `pnpm dev`. Open **/chart-demo** on the printed Vite URL. The demo generates quotes locally and can settle a five-second example trade. **/trade** uses the same lazy-loaded React and Apache ECharts Canvas component with the platform API. Apply backend migrations before running the live terminal.

The interval and style controls select the price view. Open Indicators for SMA(20), EMA(20), Bollinger(20, 2 population standard deviations), Wilder RSI(14), or MACD(12,26,9) and its signal. Pan or zoom via the chart or bottom slider. Go to live resumes following prices. Select the alarm tool and tap the price grid to arm a one-shot crossing notification. Clear alarms removes outstanding levels. The trend tool takes two taps. Drawings belong to the current chart session.

## Feed

The platform adapter loads 120 server candles and subscribes to the selected interval at 10 Hz. Load earlier pages up to the 3,000-bar window. Platform prices are scaled by 100,000. OTC volume is **tick count** derived from the deterministic sequence, in ticks per candle. Trade P/L shows the conditional net payout if the current price were the expiry price. The backend supplies the final result.

For another source pass a WebSocket URL via the MarketChart `feedUrl` prop. Use ordinary price units and Unix milliseconds for both `ts` and `t`. Send ticks as `{ts, price, seq}` with increasing sequence numbers, or send authoritative candles as `{t,o,h,l,c,v}` for the selected timeframe. In tick-only mode the component counts ticks for volume. A tick can also include an authoritative `candle` object. Configure the external URL for the chosen pair and interval. Sequence replay is supported by the built-in platform adapter.

## Measuring performance

In Chrome DevTools open **Rendering → Frame rendering stats**. Pan the slider with RSI and MACD enabled and compare frame rate on desktop and a mobile viewport. The feed updates at 10 Hz. The display frame rate during interaction is a separate measurement.

In **Performance**, record ten seconds while trading. Inspect the 100 ms timer and the `flush` / `setOption` calls in the Main track (use the Vite development server for named functions). Check their duration and the following rendering tasks: lazy update defers Canvas drawing. Compare with indicators disabled and with older history loaded. For a 60 Hz interaction, a frame has about 16.7 ms available. Reacting to a quote only recalculates the current indicator row. ECharts receives updated data arrays for changed series.
