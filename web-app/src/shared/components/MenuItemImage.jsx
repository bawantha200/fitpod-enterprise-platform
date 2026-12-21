import { useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';

/** Shows a menu photo when one is available, with a neutral placeholder otherwise. */
export default function MenuItemImage({ item, className = '' }) {
  const [failedUrl, setFailedUrl] = useState(null);
  return (
    <div
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#303030] bg-[#101010] ${className}`}
      aria-hidden="true"
    >
      {item.imageUrl && item.imageUrl !== failedUrl ? (
        <img src={item.imageUrl} alt="" loading="lazy" onError={() => setFailedUrl(item.imageUrl)} className="h-full w-full object-cover" />
      ) : (
        <ImageIcon size={22} className="text-[#6b6b6b]" />
      )}
    </div>
  );
}
