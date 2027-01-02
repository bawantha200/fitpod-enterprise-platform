import { createInitialHomePageContent } from '../../../../shared/models/website-content/websiteContentContract';

const defaultImage = createInitialHomePageContent().sections.hero.backgroundImage;

export function homeHeroBackground(sections) {
  return `url(${JSON.stringify(sections?.hero?.backgroundImage || defaultImage)})`;
}
