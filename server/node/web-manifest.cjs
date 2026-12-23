'use strict';

// Android paints the gesture bar below an installed app in the manifest's
// theme_color; a theme-color meta tag does not reach it. So that the bar does
// not stand out, the app leaves the background color of the user's theme in a
// cookie (updateColorScheme), and the manifest is served with that color.

const COLOR_COOKIE = 'risu-theme-color';

/** The color in a Cookie header as '#rrggbb', or null. */
function themeColorFromCookie(cookieHeader) {
    for (const part of String(cookieHeader || '').split(';')) {
        const [name, value] = part.split('=');
        if (name.trim() === COLOR_COOKIE && /^[0-9a-f]{6}$/i.test((value || '').trim())) {
            return '#' + value.trim().toLowerCase();
        }
    }
    return null;
}

/** The manifest's JSON text with the user's color, if there is one. */
function themedManifest(json, cookieHeader) {
    const color = themeColorFromCookie(cookieHeader);
    if (!color) {
        return json;
    }
    return JSON.stringify({ ...JSON.parse(json), theme_color: color, background_color: color });
}

module.exports = { themeColorFromCookie, themedManifest };
