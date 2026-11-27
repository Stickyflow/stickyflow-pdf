# Chrome Web Store listing

The texts and answers for the store, in the order of the developer dashboard. The screenshots lie in `screenshots/`, 1280 by 800.

## Store listing

Name: Stickyflow for PDF

Summary (at most 132 characters):

```
Opens PDFs in a full reader, and the stickyflow figures in them come alive: charts, drawings and 3D scenes.
```

Description:

```
Stickyflow for PDF opens the PDFs you visit in a full reader, and makes the stickyflow figures in them interactive.

A paper or report written with stickyflow carries the source of each figure next to its printed picture. In this reader the figure comes alive in its place: a fitted curve follows its sliders, a floor plan follows its parameters, and a 3D scene can be turned and zoomed. Every other reader still shows the printed figure, so the PDF stays an ordinary PDF.

The reader works for any PDF:
- select and search text, follow links
- zoom, rotate, and show two pages side by side
- a sidebar with the pages, the contents of the document and its live figures
- print and download the PDF as it is

Everything happens in your browser. The extension collects no data, stores nothing and sends nothing anywhere. A button in the toolbar opens the current PDF in the built-in viewer of the browser.

For PDFs on your computer, turn on "Allow access to file URLs" in the details of the extension.

Write your own papers with live figures with the stickyflow package for LuaLaTeX: https://stickyflow.org/projects/latex
```

Category: Productivity, Tools

Language: English

Icon: the 128 icon of the extension, `public/icons/icon-128.png`.

Screenshots, in this order:
1. `1-figures.png` the reader with the list of live figures in the sidebar
2. `2-fit.png` a model fitted by hand, with its sliders
3. `3-field.png` a field of densities in 3D
4. `4-house.png` a floor plan drawn from its parameters
5. `5-synth.png` a synthesizer in 3D with its panels

Homepage URL: https://stickyflow.org/projects/pdf

Support URL: https://github.com/Stickyflow/stickyflow-pdf/issues once the repository is public, otherwise https://stickyflow.org/projects/pdf

## Privacy practices

Single purpose:

```
Opens PDF files in its own reader and makes the stickyflow figures embedded in them interactive.
```

Permission justifications:

declarativeNetRequest

```
Sends a page whose address ends in .pdf to the reader of the extension instead of the built-in PDF viewer, with one redirect rule. Nothing else is redirected or blocked.
```

webRequest

```
Many sites serve a PDF from an address that does not end in .pdf. The extension reads only the Content-Type and Content-Disposition headers of top-level pages to recognize a PDF, and then opens that tab in its reader. It does not block, change or record any request.
```

Host permissions (all URLs)

```
A PDF can be opened from any site. The reader loads the PDF from its address, with the cookies of that site as the browser would, so that PDFs behind a login also open. Nothing is sent anywhere else.
```

Remote code: No, I am not using remote code. All code is in the package.

Data usage: the extension collects none of the listed kinds of data. Check the three statements:
- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

Privacy policy URL: https://stickyflow.org/datenschutz#stickyflow-for-pdf

## Distribution

Visibility: Public. Regions: all.
