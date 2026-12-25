// A JSX runtime that adds data-source="file:line" so a finding can point to the code behind it.
import * as React from 'react';

export const Fragment = React.Fragment;

export function jsxDEV(type, props, key, _isStatic, source) {
  const marked = type === React.Fragment || !source ? props : { 'data-source': `${source.fileName}:${source.lineNumber}`, ...props };
  return React.createElement(type, key === undefined ? marked : { ...marked, key });
}
