# Fonts

Geist and Geist Mono, from [google/fonts](https://github.com/google/fonts/tree/main/ofl/geist), under the licence in [OFL.txt](OFL.txt). Both hold printable ASCII, `·`, `’` and `…` alone. A character outside those falls back to a system font, and `test/page.test.tsx` fails on one.

To make them again, with [fonttools](https://github.com/fonttools/fonttools) and brotli:

```sh
fonttools varLib.instancer Geist.ttf wght=400:600 -o geist.ttf
fonttools varLib.instancer GeistMono.ttf wght=400 -o geist-mono.ttf
for font in geist geist-mono; do
  pyftsubset $font.ttf --flavor=woff2 --no-hinting --output-file=$font.woff2 \
    --unicodes=U+0020-007E,U+00B7,U+2019,U+2026 \
    --layout-features=kern,liga,calt,ccmp,ss01,tnum,mark,mkmk
done
```
