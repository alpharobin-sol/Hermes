# Fonts for share images

The share images are drawn on the server with `next/og`, which can't load the site's web fonts or variable fonts, so
the fonts it needs are kept here as static files, cut from the same families the site uses. All are under the SIL
Open Font License 1.1 (the `OFL-*.txt` files), with no Reserved Font Name.

- `SourceSerif4Display-500.ttf`: Source Serif 4, Display optical size, instanced at weight 500 from the variable font
  in `app/fonts`. The headline in each share image.
- `Onest-400.ttf` and `Onest-600.ttf`: Onest instanced at weights 400 and 600 from the variable font in `app/fonts`.
  Labels, rates and scores.
- `Onest-digits-600.woff2`: the ten digits of `Onest-600.ttf` with their tabular figures, put inside each weekly
  post's cover (`app/(site)/blog/cover`).

The lockup's word is Onest Bold (weight 700, instanced from the same variable font) outlined into the logo's paths,
under the same `OFL-Onest.txt` (see /brand).
The art the images use is `assets/images/hermes-og.jpg`, the seated Hermes in characters, written by
`design-system/assets/ascii/render-figure.sh` (provenance in that folder's README). The art's characters are drawn
with `Onest-600.ttf` from this folder.
