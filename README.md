<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/banner-dark.webp">
    <img src="assets/banner-light.webp" alt="Stickyflow for PDF: a print workshop of layouts, pages and a chart, drawn as a weathered poster" width="900">
  </picture>
</p>

<div align="center">

# stickyflow-pdf

**Live figures in papers and reports, right in the browser.**

</div>

A browser extension that opens PDFs in its own viewer. A PDF made with stickyflow figures in it comes alive there: its charts follow their sliders, its drawings follow their parameters, and its 3D scenes can be turned and zoomed. Any other PDF is shown as it is.

![The viewer with a paper whose figures are live: a chart with its slider, the pages in the sidebar](docs/viewer.png)

The viewer is a full reader for any PDF. Text can be selected and searched, links work, and the pages can be zoomed, turned and shown two side by side. The sidebar holds the pages, the contents of the document and the list of its live figures. Printing and downloading give the PDF as it is.

## How a PDF carries its figures

The page shows each figure as a picture, so the PDF reads well in every viewer. Next to it, the PDF carries an attachment named `stickyflow.json` with the SFL of each figure, its data and its place on the page. Files a figure needs, such as a 3D model, are attached as well. A note above each figure says that it is interactive. That note lies on a layer of its own, which this viewer hides.

The controls of a figure are part of its SFL: sliders drawn into the drawing and bound to its Parameters. A 3D scene can bring its sliders as a drawing of their own, which stays still below the scene while the scene is turned and zoomed.

## Install

Stickyflow for PDF is in the [Chrome Web Store](https://chromewebstore.google.com/detail/stickyflow-for-pdf/lkfkmmdfkgfghhldagcdpcomjamcihjn), for Chrome and the browsers built on it. For PDFs on this computer, open the details of the extension and turn on "Allow access to file URLs".

A PDF that is opened in the browser now goes to this viewer. The last button in the toolbar opens it in the viewer of the browser.

## Build it from source

1. Run `npm install` and `npm run build`.
2. Open `chrome://extensions`, turn on the developer mode and choose "Load unpacked" with the `dist` folder.

## Sample PDFs

The sample PDFs are made from the examples of the SFL gallery, which is a private repository. The tools look for it beside this project, in `../SFL-Gallery`, or in the folder named by `SFL_GALLERY`.

`npm run paper -- <folder>` writes a demo paper into the folder: a two-column article with four live figures, from a chart to a 3D scene.

`npm run samples -- <folder>` writes one PDF for each figure on its own.

Without a folder, both write into `out`.

## Trying an unreleased library

With `STICKYFLOW_LOCAL=1`, the build takes stickyflow from its sources in `../stickyflow.js` instead of from npm.

## License

Apache License 2.0, see `LICENSE`. The extension bundles PDF.js and stickyflow.js, both under the same license; `public/THIRD_PARTY_NOTICES.txt` names them.
