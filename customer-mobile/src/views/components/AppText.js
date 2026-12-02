import React from 'react';
import { Text as RNText } from 'react-native';

const AppText = ({ className, style, ...props }) => (
  <RNText
    {...props}
    className={className}
    style={style}
  />
);

export default AppText;
