# Flags

Country flags of 24 × 24 px, named after the ISO 3166-1 alpha-2 code in lowercase. The flag itself is 20 × 16 px with rounded corners. Use them through `getCountryFlag` in `@stamhoofd/components`.

`be.svg`, `fr.svg` and `nl.svg` are our own. The others are adapted from the [4x3 flags of flag-icons](https://github.com/lipis/flag-icons/tree/main/flags/4x3).

## Adding a flag

1. Download `<code>.svg` from the [4x3 folder](https://github.com/lipis/flag-icons/tree/main/flags/4x3).
2. Put the contents of its `<svg>` element in this template, which crops the flag to our size and rounds the corners:

    ```svg
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <clipPath id="corners"><rect x="2" y="4" width="20" height="16" rx="3.33333"/></clipPath>
    <g clip-path="url(#corners)">
    <svg x="2" y="4" width="20" height="16" viewBox="0 0 640 480" preserveAspectRatio="xMidYMid slice" fill="#000">
    <!-- contents of the original -->
    </svg>
    </g>
    </svg>
    ```

3. Replace `xlink:href` with `href`.
4. Make the colors less saturated, like the Belgian flag. In HSV:

    | Color                | Saturation | Value       |
    | -------------------- | ---------- | ----------- |
    | Yellow (hue 40°–70°) | × 0.53     | at most 99% |
    | Other colors         | × 0.85     | at most 88% |
    | Black                | `#121212`  |             |
    | White                | unchanged  |             |

5. Add the country to `Country` in `@stamhoofd/types`, `CountryHelper.getName` in `@stamhoofd/structures` and `getCountryFlag` in `@stamhoofd/components`.

## License of flag-icons

The MIT License (MIT)

Copyright (c) 2013 Panayiotis Lipiridis

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies
of the Software, and to permit persons to whom the Software is furnished to do
so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
