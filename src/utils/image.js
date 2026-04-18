import sharp from 'sharp';
import { join } from 'node:path';

const DATA_DIR = join(process.cwd(), 'data');
const THUMBNAIL_WIDTH = 300;

export async function processPage(inputBuffer, pageRatio, imageFilename, thumbFilename) {
  const imagePath = join(DATA_DIR, 'images', imageFilename);
  const thumbPath = join(DATA_DIR, 'thumbnails', thumbFilename);

  // Store the original image as-is (just optimize, no padding/cropping).
  // Padding color is adjustable per-notebook in the future,
  // so we never bake it into the stored image.
  await sharp(inputBuffer)
    .resize(2400, 3400, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 90 })
    .toFile(imagePath);

  // Generate thumbnail
  await sharp(imagePath)
    .resize(THUMBNAIL_WIDTH, null, { fit: 'inside' })
    .jpeg({ quality: 75 })
    .toFile(thumbPath);

  return { imagePath: `images/${imageFilename}`, thumbnailPath: `thumbnails/${thumbFilename}` };
}
