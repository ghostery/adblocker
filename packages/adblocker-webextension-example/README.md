Blocking ads in WebExtension (Chrome and Firefox support) using [@ghostery/adblocker-webextension](https://github.com/ghostery/adblocker/tree/master/packages/adblocker-webextension).

1. `npm run build` will build the extension
2. Open your browser and load "unpacked extension" from this folder
3. On re-build, reload the extension in browser

Alternatively, using the following two commands:

* `npm run start:firefox`
* `npm run start:chromium`

Checkout [background.ts](https://github.com/ghostery/adblocker/blob/master/packages/adblocker-webextension-example/background.ts) and [content-script.ts](https://github.com/ghostery/adblocker/blob/master/packages/adblocker-webextension-example/content-script.ts) for more details!
