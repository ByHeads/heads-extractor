import { describe, it, expect } from 'vitest';
import { scrubSensitive } from './run-log.js';

describe('scrubSensitive', () => {
  it('redacts Bearer tokens', () => {
    expect(scrubSensitive('Authorization: Bearer abc.def.ghi')).toBe(
      'Authorization: Bearer [redacted]',
    );
  });

  it('redacts X-Api-Key header values', () => {
    expect(scrubSensitive('header X-Api-Key: secret-key-123 trailing')).toBe(
      'header X-Api-Key: [redacted] trailing',
    );
  });

  it('redacts client_secret query parameter', () => {
    expect(
      scrubSensitive(
        'POST https://t.com/oauth2/v1/token?grant_type=x&client_secret=topsecret123&y=z',
      ),
    ).toBe('POST https://t.com/oauth2/v1/token?grant_type=x&client_secret=[redacted]&y=z');
  });

  it('redacts access_token in JSON', () => {
    expect(scrubSensitive('body: {"access_token":"abc123","x":1}')).toBe(
      'body: {"access_token":"[redacted]","x":1}',
    );
  });

  it('leaves benign text alone', () => {
    expect(scrubSensitive('endpoint z-reports: 42 rows')).toBe('endpoint z-reports: 42 rows');
  });
});
