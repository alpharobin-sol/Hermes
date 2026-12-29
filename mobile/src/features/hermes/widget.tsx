import { Platform } from 'react-native'
import { FlexWidget, requestWidgetUpdate, SvgWidget, TextWidget } from 'react-native-android-widget'
import type { ColorProp, WidgetTaskHandlerProps } from 'react-native-android-widget'
import { createMMKV } from 'react-native-mmkv'

import { HERMES_API } from './api'
import { gapText, pctText, usdText } from './format'

/**
 * HERMES ON THE HOME SCREEN (Android)
 * One widget: SOL's price with its move over 24 hours (CoinGecko), what your wallet holds across Hermes's routes and its
 * move over 24 hours from prices alone, and the top rated route with the best APY for SOL and for USDC. One small
 * answer from Hermes (GET /api/widget), so no CoinGecko key ships in the app.
 *
 * - When: Android asks every 30 minutes, the alerts check asks when it runs (about every 15), and the app asks when a
 *   wallet connects or disconnects. The last answer is kept on the phone, so a widget added offline shows the last
 *   reading with its time, never a made-up number.
 * - The wallet: its address is kept on the phone while it's connected in Hermes, and goes to Hermes for this read only,
 *   as Portfolio's does. Disconnect forgets it.
 * - Sizes: the routes show when the widget is tall enough: SOL's from 160dp, SOL's and USDC's from 180dp.
 * - Night and Aurora follow the phone's dark mode.
 */

export const WIDGET_NAME = 'HermesWidget'

const storage = createMMKV({ id: 'hermes' })
const KEY_WALLET = 'widget.wallet'
const KEY_LAST = 'widget.last'
const native = Platform.OS === 'android'

export interface WidgetData {
  sol: { usd: number; change24h: number | null; source: 'CoinGecko' | 'Pyth' | 'Jupiter' } | null
  top: { token: 'SOL' | 'USDC'; id: string; name: string; apy: number; safety: number }[]
  portfolio: {
    totalUsd: number | null
    change24h: { usd: number; share: number } | null
    positions: number
    partial: boolean
  } | null
  updatedAt: string
}

// The palette from design-system/tokens.json: Night and Aurora
type Palette = Record<'background' | 'foreground' | 'muted' | 'plate' | 'ink' | 'wing', ColorProp>
const THEMES: Record<'dark' | 'light', Palette> = {
  dark: {
    background: '#21130e', // card
    foreground: '#f7e6c4',
    muted: '#c7a988',
    plate: '#1c100b',
    ink: '#3fd0d2', // teal as text: the best APY
    wing: '#1ab5b7',
  },
  light: {
    background: '#fcf5e6', // vellum
    foreground: '#2b140e',
    muted: '#6b4a36',
    plate: '#f8eeda',
    ink: '#086668',
    wing: '#1ab5b7',
  },
}

// The Hermes wing (frontend/public/brand/hermes-wing.svg)
const WING = (fill: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1135.83 1405.6"><path fill="${fill}" d="M68.72 463.71a143.3 143.3 0 0 1 72.81-100.91L751.66 32.06c193.08-104.67 420.92 62.39 379.17 278l-21.59 111.49c-23.68 122.26-130.72 210.57-255.26 210.57H209.83c-89.19 0-156.72-80.6-141.11-168.41m41.91 288.37A93.3 93.3 0 0 1 184.59 719l471.2 13.35c135.1 3.82 204.89 163.07 116.14 265l-66.5 76.37a160 160 0 0 1-200.89 33.36L135.15 893.03c-50.25-29.12-61.99-96.57-24.52-140.95M47.19 983.75a65.2 65.2 0 0 1 55.77 9.52l271.21 192.85c75.72 53.84 54.7 171.52-34.98 195.82l-73.12 19.81A110 110 0 0 1 138.53 1344L6.68 1075.07c-17.85-36.42 1.54-80.12 40.51-91.32"/></svg>`

const REGULAR = 'Inter-Regular'
const SEMIBOLD = 'HermesInter-SemiBold' // tabular figures built in, so numbers hold their width

// ---------- The wallet the widget follows ----------

export function widgetWallet(): string | null {
  return storage.getString(KEY_WALLET) ?? null
}

export function rememberWidgetWallet(address: string) {
  if (widgetWallet() === address) return
  storage.set(KEY_WALLET, address)
  void updateWidget()
}

export function forgetWidgetWallet() {
  storage.remove(KEY_WALLET)
  void updateWidget()
}

// ---------- Data ----------

function lastData(): WidgetData | null {
  try {
    const saved = storage.getString(KEY_LAST)
    return saved ? (JSON.parse(saved) as WidgetData) : null
  } catch {
    return null
  }
}

async function fetchData(): Promise<WidgetData | null> {
  const wallet = widgetWallet()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15_000)
  try {
    const res = await fetch(`${HERMES_API}/api/widget${wallet ? `/${wallet}` : ''}`, {
      headers: { accept: 'application/json' },
      signal: controller.signal,
    })
    const json = await res.json()
    if (!res.ok || !json?.success || !json.widget) return null
    const data = json.widget as WidgetData
    storage.set(KEY_LAST, JSON.stringify(data))
    return data
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

// ---------- The layout ----------

function timeOf(iso: string): string {
  const date = new Date(iso)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

function Label({ text, palette }: { text: string; palette: Palette }) {
  return (
    <TextWidget text={text} style={{ fontSize: 11, fontFamily: REGULAR, color: palette.muted, letterSpacing: 0.66 }} />
  )
}

function RouteRow({ route, palette, narrow }: { route: WidgetData['top'][number]; palette: Palette; narrow: boolean }) {
  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: `hermes://route/${route.id}` }}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        width: 'match_parent',
        height: 20,
      }}
    >
      <TextWidget
        text={
          narrow
            ? `${route.name} ${route.token} · Safety ${route.safety}`
            : `${route.name}  ·  ${route.token}  ·  Safety ${route.safety}`
        }
        truncate="END"
        maxLines={1}
        style={{ fontSize: narrow ? 12 : 13, fontFamily: REGULAR, color: palette.foreground }}
      />
      <TextWidget text={pctText(route.apy)} style={{ fontSize: 13, fontFamily: SEMIBOLD, color: palette.ink }} />
    </FlexWidget>
  )
}

export function HermesWidget({
  data,
  wallet,
  width,
  height,
  palette,
}: {
  data: WidgetData | null
  wallet: boolean
  width: number
  height: number
  palette: Palette
}) {
  // Rows that fit: 14 padding a side, a 20 header, 40 for positions, the routes' 14 label and 20 a row, 14 for the
  // credit, 8 between
  const routes = data?.top ?? []
  const routeRows = height >= 180 ? routes.slice(0, 2) : height >= 160 ? routes.slice(0, 1) : []
  const narrow = width < 250
  const sol = data?.sol ?? null
  const portfolio = data?.portfolio ?? null

  return (
    <FlexWidget
      clickAction="OPEN_APP"
      style={{
        width: 'match_parent',
        height: 'match_parent',
        flexDirection: 'column',
        justifyContent: 'space-between',
        backgroundColor: palette.background,
        borderRadius: 24,
        padding: 14,
      }}
    >
      {/* The wing and SOL's price */}
      <FlexWidget
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          width: 'match_parent',
          height: 20,
        }}
      >
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center' }}>
          <SvgWidget svg={WING(palette.wing)} style={{ width: 14, height: 17 }} />
          {narrow ? null : (
            <TextWidget
              text="Hermes"
              style={{ fontSize: 13, fontFamily: SEMIBOLD, color: palette.foreground, marginLeft: 6 }}
            />
          )}
        </FlexWidget>
        <TextWidget
          text={sol ? `SOL ${usdText(sol.usd)}${sol.change24h !== null ? `  ${gapText(sol.change24h)}` : ''}` : 'SOL —'}
          style={{ fontSize: 13, fontFamily: SEMIBOLD, color: palette.foreground }}
        />
      </FlexWidget>

      {/* Your positions */}
      <FlexWidget
        clickAction="OPEN_URI"
        clickActionData={{ uri: 'hermes://portfolio' }}
        style={{ flexDirection: 'column', width: 'match_parent', height: 40 }}
      >
        <Label text={wallet ? 'YOUR POSITIONS' : 'PORTFOLIO'} palette={palette} />
        {wallet && portfolio ? (
          <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', width: 'match_parent' }}>
            <TextWidget
              text={portfolio.totalUsd !== null ? usdText(portfolio.totalUsd) : '—'}
              style={{ fontSize: 20, fontFamily: SEMIBOLD, color: palette.foreground }}
            />
            {portfolio.change24h && (portfolio.totalUsd ?? 0) > 0 ? (
              <TextWidget
                text={`  ${gapText(portfolio.change24h.share)} in 24h`}
                style={{ fontSize: 13, fontFamily: REGULAR, color: palette.muted }}
              />
            ) : null}
          </FlexWidget>
        ) : (
          <TextWidget
            text={wallet ? 'Waiting for Hermes' : 'Connect a wallet in Hermes'}
            maxLines={1}
            truncate="END"
            style={{ fontSize: 15, fontFamily: REGULAR, color: palette.foreground }}
          />
        )}
      </FlexWidget>

      {/* The best top rated route per token */}
      {routeRows.length ? (
        <FlexWidget style={{ flexDirection: 'column', width: 'match_parent' }}>
          <Label text="TOP RATED, BEST APY" palette={palette} />
          {routeRows.map((route) => (
            <RouteRow key={route.id} route={route} palette={palette} narrow={width < 300} />
          ))}
        </FlexWidget>
      ) : null}

      {/* CoinGecko's credit, and when this was read */}
      <FlexWidget style={{ flexDirection: 'row', justifyContent: 'space-between', width: 'match_parent', height: 14 }}>
        <TextWidget
          text={sol?.source === 'Jupiter' ? 'SOL price by Jupiter' : 'Price data by CoinGecko'}
          style={{ fontSize: 11, fontFamily: REGULAR, color: palette.muted }}
          clickAction="OPEN_URI"
          clickActionData={{ uri: 'https://www.coingecko.com/en/api/?utm_source=hermes&utm_medium=referral' }}
        />
        <TextWidget
          text={data ? `As of ${timeOf(data.updatedAt)}` : 'Not read yet'}
          style={{ fontSize: 11, fontFamily: REGULAR, color: palette.muted }}
        />
      </FlexWidget>
    </FlexWidget>
  )
}

function render(data: WidgetData | null, width: number, height: number) {
  const wallet = widgetWallet() !== null
  return {
    light: <HermesWidget data={data} wallet={wallet} width={width} height={height} palette={THEMES.light} />,
    dark: <HermesWidget data={data} wallet={wallet} width={width} height={height} palette={THEMES.dark} />,
  }
}

// ---------- Android's calls ----------

export async function widgetTaskHandler({ widgetInfo, widgetAction, renderWidget }: WidgetTaskHandlerProps) {
  if (widgetAction === 'WIDGET_DELETED' || widgetAction === 'WIDGET_CLICK') return
  // The last reading first, so a resize or a new widget draws at once, then a fresh one
  const last = lastData()
  if (last || widgetAction === 'WIDGET_ADDED') renderWidget(render(last, widgetInfo.width, widgetInfo.height))
  if (widgetAction === 'WIDGET_RESIZED' && last) return
  const fresh = await fetchData()
  if (fresh) renderWidget(render(fresh, widgetInfo.width, widgetInfo.height))
}

// Redraws every Hermes widget on the home screen from a fresh read (the alerts check, a wallet change)
export async function updateWidget() {
  if (!native) return
  try {
    // One read for every widget placed, asked only once Android lists one
    let read: Promise<WidgetData | null> | null = null
    await requestWidgetUpdate({
      widgetName: WIDGET_NAME,
      renderWidget: async ({ width, height }) => {
        read ??= fetchData().then((fresh) => fresh ?? lastData())
        return render(await read, width, height)
      },
    })
  } catch {
    // No widget on the home screen, or the launcher is away: nothing to draw
  }
}
