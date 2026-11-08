# stickyflow PDF

A browser extension that opens PDFs in its own viewer. A PDF made with stickyflow figures in it comes alive there: its charts follow their sliders, and its drawings follow their parameters. Any other PDF is shown as it is.

## How a PDF carries its figures

The page shows each figure as a picture, so the PDF reads well in every viewer. Next to it, the PDF carries an attachment named `stickyflow.json` with the SFL of each figure, its data and its place on the page. A note on the page says that the figure is interactive. That note lies on a layer of its own, which this viewer hides.

## Load it

1. Run `npm install` and `npm run build`.
2. Open `chrome://extensions`, turn on the developer mode and choose "Load unpacked" with the `dist` folder.
3. For PDFs on this computer, open the details of the extension and turn on "Allow access to file URLs".

A PDF that is opened in the browser now goes to this viewer. "Open in the built-in viewer" at the top shows it in the viewer of the browser.

## Sample PDFs

`npm run samples -- <folder>` writes two sample PDFs into the folder: a chart with a slider and a building section with its parameters.
