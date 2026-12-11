# Save to Design Library (Chrome extension)

Save any image on the web into your Design Library, like Pinterest's "Save" button.

## Ways to save

- **Hover**: point at any image (150 px or larger) and press **Save**. It works through the transparent layers many sites put over their images, and picks the largest size the page offers (`srcset`, Pinterest originals, Dribbble, Behance, Unsplash).
- **Right-click**: on an image, choose **Save image to Design Library**. Where the site covers its images, choose **Save the image under the cursor**.
- **Toolbar button** (or <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>): pick from every image on the page, save a screenshot of what's visible, or capture the whole page (desktop and phone) the way **Add → Website** does.

Saved images are grouped by site (everything from `dribbble.com` sits together), keep the page they came from, and are tagged by the library's worker like any upload.

## Install

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Choose **Load unpacked** and select this `extension` folder.
3. The settings page opens. Enter the library address (`https://lickka.netlify.app`) and an access token, then choose **Save and test**.

To get a token, sign in to the library with Google, open **Connect & tokens** in the sidebar and choose **Create token**. Copy it straight away: it's shown only once. You can revoke it there at any time. The server's shared `API_TOKEN` also works.

It works in Chrome, Edge, Brave, Arc and other Chromium browsers. To update it after a change, press the reload icon on its card in `chrome://extensions`.

## Notes

- The token is kept in this browser's extension storage and is only sent to the library address you entered.
- Images over 4.5 MB are resized (longest side 4096 px) so they fit Netlify's upload limit. SVGs can't be saved yet; use a screenshot.
- Icons come from `web/public/logo.png`.
