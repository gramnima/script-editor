// Bundle with:
// npx esbuild tools/theme_entry.js --bundle --format=esm --minify --legal-comments=none --outfile=web/theme.js
import { argbFromHex, hexFromArgb, Hct, SchemeTonalSpot, MaterialDynamicColors } from "@material/material-color-utilities";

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

export function themeCss(hex)
{
    const mdc = new MaterialDynamicColors();
    function vars(dark)
    {
        const scheme = new SchemeTonalSpot(Hct.fromInt(argbFromHex(hex)), dark, 0);
        return ROLES.map(r => `--md-sys-color-${to_kebab(r)}:${hexFromArgb(mdc[r]().getArgb(scheme))};`).join("");
    }
    return `:root{${vars(true)}}\n@media (prefers-color-scheme: light){:root{${vars(false)}}}`;
}
