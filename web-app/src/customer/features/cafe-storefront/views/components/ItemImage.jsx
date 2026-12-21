/**
 * ItemImage.jsx  (View component)
 * The picture of a menu item: its photo (item.imageUrl) if it has one,
 * otherwise its emoji on a dark tile. If the photo cannot be loaded, the
 * emoji tile is shown instead. `item` can be a menu item or a cart / order
 * line. `className` sets the height, for example "h-32".
 */
import { useState } from 'react';

export default function ItemImage({ item, className = 'h-32', emojiClass = 'text-5xl' }) {
  const [failedUrl, setFailedUrl] = useState(null);
  const showPhoto = item.imageUrl && failedUrl !== item.imageUrl;

  if (showPhoto) {
    return <img src={item.imageUrl} alt="" className={`w-full object-cover ${className}`} onError={() => setFailedUrl(item.imageUrl)} />;
  }
  return (
    <div aria-hidden="true" className={`flex w-full items-center justify-center bg-[#252525] ${className}`}>
      <span className={emojiClass}>{item.emoji ?? '🥤'}</span>
    </div>
  );
}
