// 打包：npm i @material/material-color-utilities@0.4.0 esbuild，然後
// npx esbuild tools/theme-entry.js --bundle --format=esm --minify --legal-comments=none --outfile=web/theme.js（再補回檔頭兩行註解）
// 由種子色產生 MD3 色彩 token（深色 + 淺色），輸出與 colors.css 相同格式的 CSS 文字。
import { argbFromHex, hexFromArgb, Hct, SchemeTonalSpot, MaterialDynamicColors } from '@material/material-color-utilities';
const ROLES = ['primary','onPrimary','primaryContainer','onPrimaryContainer','secondary','onSecondary','secondaryContainer','onSecondaryContainer','tertiary','onTertiary','tertiaryContainer','onTertiaryContainer','error','onError','errorContainer','onErrorContainer','surface','onSurface','surfaceVariant','onSurfaceVariant','surfaceContainerLowest','surfaceContainerLow','surfaceContainer','surfaceContainerHigh','surfaceContainerHighest','outline','outlineVariant','inverseSurface','inverseOnSurface','inversePrimary','scrim'];
const kebab = s => s.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
export function themeCss(hex) {
  const mdc = new MaterialDynamicColors();
  const vars = dark => {
    const s = new SchemeTonalSpot(Hct.fromInt(argbFromHex(hex)), dark, 0);
    return ROLES.map(r => `--md-sys-color-${kebab(r)}:${hexFromArgb(mdc[r]().getArgb(s))};`).join('');
  };
  return `:root{${vars(true)}}\n@media (prefers-color-scheme: light){:root{${vars(false)}}}`;
}
