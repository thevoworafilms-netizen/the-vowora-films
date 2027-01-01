import { defineConfig } from 'astro/config';
import react from '@astrojs/react';

export default defineConfig({
  site: 'https://thevoworafilms-netizen.github.io',
  base: '/the-vowora-films',
  integrations: [react()],
});
