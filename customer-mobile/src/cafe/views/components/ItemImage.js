/**
 * ItemImage.js  (View component)
 * The picture of a menu item: its photo if one was added in
 * constants/menuImages.js, otherwise its emoji on a dark tile.
 * `item` can be a menu item or a cart / order line (both have an emoji).
 */
import React from 'react';
import { Image, View } from 'react-native';
import Text from './CafeText';
import menuImages from '../../constants/menuImages';
import { COLORS } from '../../constants/cafeTheme';

const ItemImage = ({ item, height = 112, width = '100%', emojiSize = 44, radius = 0 }) => {
  const photo = menuImages[item.menuItemId ?? item.id];

  if (photo) {
    return <Image source={photo} style={{ width, height, borderRadius: radius }} resizeMode="cover" accessibilityIgnoresInvertColors />;
  }
  return (
    <View style={{ width, height, borderRadius: radius, backgroundColor: COLORS.TILE, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontSize: emojiSize }}>{item.emoji}</Text>
    </View>
  );
};

export default ItemImage;
