import { getImage } from 'astro:assets';
import publications from '../../../config/publications.json';
import recruitment from '../../../www/assets/redesign/recruitment-hero-v3.webp';
import themis from '../assets/studio/themis.webp';

interface SocialImage {
  src: string;
  type: string;
  alt: string;
  width?: number;
  height?: number;
}

export async function socialImage(publishedImage?: string): Promise<SocialImage> {
  const article = publications.publications.find(entry => entry.image === publishedImage);
  if (article) return { src: article.image, type: 'image/webp', alt: article.imageAlt };
  if (publishedImage === '/assets/redesign/recruitment-hero-v3.webp') {
    return {
      src: publishedImage, type: 'image/webp', width: recruitment.width, height: recruitment.height,
      alt: 'Подбор персонала в ЭЛЕГСО',
    };
  }

  // Anchor the wide crop at the top so a messenger's central square retains the face and both pans.
  const width = themis.width;
  const height = Math.round(width * 630 / 1200);
  const cover = await getImage({ src: themis, width, height, fit: 'cover', position: 'top', format: 'jpeg', quality: 88 });
  return { src: cover.src, type: 'image/jpeg', width, height, alt: 'Фемида с весами на фоне гор и каменных арок ЭЛЕГСО' };
}
