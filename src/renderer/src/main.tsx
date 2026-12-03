import { render } from '@solidjs/web'
// The typeface is bundled with the app; nothing is fetched when the window opens.
import '@fontsource-variable/rubik'
import { App } from './App'
import { startTheme } from './theme'
import './styles.css'

startTheme()
render(() => <App />, document.getElementById('root')!)
