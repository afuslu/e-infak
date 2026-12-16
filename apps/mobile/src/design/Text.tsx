import React, { createContext, useContext } from 'react';
import { Platform, Text as RNText, type TextProps } from 'react-native';

/** Telefonda hazır bulunan yazı tipleri; indirilen dosya yoktur. */
const FONTS: Record<string, string | undefined> = Platform.select<Record<string, string | undefined>>({
  ios: { serif: 'Georgia', modern: 'Avenir Next', narrow: 'Avenir Next Condensed' },
  android: { serif: 'serif', modern: 'sans-serif-medium', narrow: 'sans-serif-condensed' },
  default: { serif: 'Georgia, serif', modern: '"Avenir Next", "Segoe UI", sans-serif', narrow: '"Avenir Next Condensed", "Arial Narrow", sans-serif' },
})!;
export const fontOf = (pair?: string) => (pair ? FONTS[pair] : undefined);
export const FontContext = createContext<string | undefined>(undefined);

/** Temadaki yazı tipini kullanan Text. */
export function Text({ style, ...rest }: TextProps) {
  const fontFamily = useContext(FontContext);
  return <RNText {...rest} style={fontFamily ? [{ fontFamily }, style] : style} />;
}
