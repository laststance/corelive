import { startPopup, type PopupChrome } from './popup'

declare const chrome: PopupChrome

void startPopup(chrome, () => window.close())
