import React, { useEffect, useState } from 'react';

interface SafeImageProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src?: string | null;
  fallbackSrc?: string;
  fallbackNode?: React.ReactNode;
}

export const SafeImage: React.FC<SafeImageProps> = ({
  src,
  fallbackSrc,
  fallbackNode,
  alt = '',
  referrerPolicy = 'no-referrer',
  onError,
  ...rest
}) => {
  const normalizedSrc = src?.trim() || '';
  const [stage, setStage] = useState<'primary' | 'fallback' | 'empty'>(
    normalizedSrc ? 'primary' : fallbackSrc ? 'fallback' : 'empty'
  );

  useEffect(() => {
    setStage(normalizedSrc ? 'primary' : fallbackSrc ? 'fallback' : 'empty');
  }, [normalizedSrc, fallbackSrc]);

  const resolvedSrc =
    stage === 'primary'
      ? normalizedSrc
      : stage === 'fallback' && fallbackSrc
        ? fallbackSrc
        : '';

  if (!resolvedSrc || stage === 'empty') {
    if (fallbackNode) {
      return <>{fallbackNode}</>;
    }
    return null;
  }

  return (
    <img
      {...rest}
      src={resolvedSrc}
      alt={alt}
      referrerPolicy={referrerPolicy}
      onError={(e) => {
        onError?.(e);
        if (stage === 'primary' && fallbackSrc && fallbackSrc !== normalizedSrc) {
          setStage('fallback');
        } else {
          setStage('empty');
        }
      }}
    />
  );
};
