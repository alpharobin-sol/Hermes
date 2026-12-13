import { Redirect, useLocalSearchParams } from 'expo-router'

// The app has no route page (owner's call, 12 Dec 2026): a route opens in detail inside Home's deposit card, as on the
// website's phone view. A link made before (the home screen widget's hermes://route/<id>, an alert from an earlier
// version) lands there, with that route picked and its Details open.
export default function RouteRedirect() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <Redirect href={id ? { pathname: '/', params: { route: id } } : '/'} />
}
