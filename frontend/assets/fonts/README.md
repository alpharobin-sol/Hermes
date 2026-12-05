# Fonts for share images

The share images are drawn on the server with `next/og`, which can't load the site's web fonts or turn on OpenType
features, so the fonts it needs are kept here as files. All are under the SIL Open Font License 1.1 (the `OFL-*.txt`
files), with no Reserved Font Name.

- `HermesCormorant-SemiBold.ttf`: Cormorant Garamond with lining figures made the default (each digit points at its
  `.lf` glyph) and renamed, since "Project 0" would read as "Project o".
- `HermesInter-SemiBold.ttf`: Inter 4.001 at weight 600 and optical size 28, cut from the variable font, with tabular
  figures made the default (digits and number punctuation point at their `.tf` glyphs, so rates line up), subset to
  Latin and renamed. Used for rates, scores and labels in capitals.
- `Inter-Medium.ttf`: unchanged, from Google Fonts. Used for sentences.
