// Bundle with:
// npx esbuild tools/theme_entry.js --bundle --format=esm --minify --legal-comments=none --outfile=web/theme.js
// npm install --no-save --package-lock=false @material/material-color-utilities@0.4.0 esbuild@0.25.12
import { argbFromHex, hexFromArgb, Hct, SchemeTonalSpot, MaterialDynamicColors, TonalPalette } from "@material/material-color-utilities";

const ROLES = [
    "primary", "onPrimary", "primaryContainer", "onPrimaryContainer",
    "secondary", "onSecondary", "secondaryContainer", "onSecondaryContainer",
    "tertiary", "onTertiary", "tertiaryContainer", "onTertiaryContainer",
    "error", "onError", "errorContainer", "onErrorContainer",
    "surface", "onSurface", "surfaceVariant", "onSurfaceVariant",
    "surfaceContainerLowest", "surfaceContainerLow", "surfaceContainer",
    "surfaceContainerHigh", "surfaceContainerHighest",
    "outline", "outlineVariant", "inverseSurface", "inverseOnSurface",
    "inversePrimary", "scrim",
];

function to_kebab(str)
{
    return str.replace(/[A-Z]/g, ch => "-" + ch.toLowerCase());
}

export function themeCss(hex, tone = "soft", custom = {})
{
    const mdc = new MaterialDynamicColors();
    const source = Hct.fromInt(argbFromHex(hex));
    const tint = tone === "cool" ? "#1e88e5" : tone === "custom" && custom.fixed ? custom.color : null;
    const hue = tint ? Hct.fromInt(argbFromHex(tint)).hue : source.hue;
    const neutral = tone === "gray" ? 0 : tone === "custom" ? custom.neutral : 2;
    const variant = tone === "gray" ? 0 : tone === "custom" ? custom.variant : 4;
    function vars(dark)
    {
        const scheme = new SchemeTonalSpot(source, dark, 0);
        if (tone !== "original")
        {
            scheme.neutralPalette = TonalPalette.fromHueAndChroma(hue, neutral);
            scheme.neutralVariantPalette = TonalPalette.fromHueAndChroma(hue, variant);
        }
        return ROLES.map(r => `--md-sys-color-${to_kebab(r)}:${hexFromArgb(mdc[r]().getArgb(scheme))};`).join("");
    }
    return `:root{${vars(true)}}\n@media (prefers-color-scheme: light){:root{${vars(false)}}}`;
}
