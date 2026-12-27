# ComfyUI Gallery

Browse the images you have made in ComfyUI together with the prompt stored inside them. It runs on your own computer: nothing to install, and no images are uploaded.

## Download and start

1. Click **Code** at the top of this page, then **Download ZIP**.
2. Unpack the whole ZIP file. The gallery does not work from inside the ZIP.
3. Open `index.html` in Edge or Chrome.
4. Click **Choose folder** and pick the folder where ComfyUI saves your images.

Keep all the files together in the same folder.

## What it does

- Shows the full prompt, image size and folder for each image, in a grid or a list
- Searches prompts, file names and folders, including subfolders
- Filters by folder and image size
- Compares two images side by side and marks what differs in the prompt and settings, such as seed, steps, sampler, model and LoRA
- **Refresh** reads only new and changed images. Choose a folder in the filter to refresh just that one.
- **Forget folder** makes the browser stop remembering your folder. Your files are not touched.

Prompts are read from PNG files that still contain their ComfyUI data. JPG and WebP images are shown without a prompt. Some custom nodes store their text in ways the gallery cannot read.

## Privacy

The gallery only reads files, and it is blocked from loading anything from the internet. If you let the browser remember the folder, other HTML files opened from your computer may be able to reach it. Choose "Allow this time" to be on the safe side, and do not open HTML files you do not trust.

Before you share a PNG made in ComfyUI, remember that it can contain your prompt, your workflow and folder paths from your computer.

## Font

Familjen Grotesk is included under the SIL Open Font License 1.1. See `fonts/OFL.txt`.
