# Sauce+ Plugin for Grayjay

A [Grayjay](https://grayjay.app) plugin for [Sauce+](https://sauceplus.com), forked from the
[Floatplane plugin](https://github.com/kaidelorenzo/grayjay-floatplane): Sauce+ uses Floatplane's API and video CDN.

## Installation

Open this link

`grayjay://plugin/https://github.com/Titaniumtown/grayjay-sauceplus/releases/latest/download/config.json`

Or scan the QR code from the Grayjay app

[![Scan this QR code in the Grayjay app to install this Sauce+ plugin for Grayjay](assets/qr.svg)](grayjay://plugin/https://github.com/Titaniumtown/grayjay-sauceplus/releases/latest/download/config.json)

## Missing Features

-   [ ] Downloading HLS streams. [MR #89](https://gitlab.futo.org/videostreaming/grayjay/-/merge_requests/89)
    added encrypted HLS download support, but other issues upstream are blocking this from working. In the mean-time this plugin supports downloading the MP4 from creators that have enabled the ability to download videos.
-   [ ] Non video content

## Development

0.  Using [these swagger docs](https://jman012.github.io/FloatplaneAPIDocs/SwaggerUI-full/)
1.  install typescript (`tsc`) and `node/npm`, `deno` or, `bun`
2.  `npm update`
3.  `tsc`
4.  `npm run dev:node`

## TODO

-   [ ] Implement missing features

## How to create a private key for signing plugin scripts

`ssh-keygen -t rsa -b 2048 -m PEM -f private-key.pem`
