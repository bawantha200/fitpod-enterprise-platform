/**
 * ItemImage.js  (View component)
 * The picture of a menu item. It uses, in this order:
 *   1. the photo's web address (item.imageUrl) - what the admin will upload later
 *   2. a photo file listed in constants/cafeMenuImages.js
 *   3. the item's emoji on a dark tile
 * If a web address cannot be loaded, the emoji tile is shown instead.
 * `item` can be a menu item or a cart / order line (all have an emoji).
 */
import React, { useState } from 'react';
import { Image, View } from 'react-native';
import Text from './AppText';
import menuImages from '../../constants/cafeMenuImages';
import { COLORS } from '../../constants/cafeTheme';

const ItemImage = ({ item, height = 112, width = '100%', emojiSize = 44, radius = 0 }) => {
  const [urlFailed, setUrlFailed] = useState(false);

  const source = item.imageUrl && !urlFailed ? { uri: item.imageUrl } : menuImages[item.menuItemId ?? item.id];

  if (source) {
    return (
      <Image
        source={source}
        style={{ width, height, borderRadius: radius }}
        resizeMode="cover"
        onError={() => setUrlFailed(true)}
        accessibilityIgnoresInvertColors
      />
    );
  }
  return (
    <View style={{ width, height, borderRadius: radius, backgroundColor: COLORS.TILE, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontSize: emojiSize }}>{item.emoji}</Text>
    </View>
  );
};

export default ItemImage;
