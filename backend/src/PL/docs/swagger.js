// Serves the API documentation:
//   /api/docs           interactive Swagger UI page
//   /api/openapi.json   the raw OpenAPI description
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { Router } = require('express');
const YAML = require('yaml');
const swaggerUi = require('swagger-ui-express');
const spec = YAML.parse(fs.readFileSync(path.join(__dirname, 'openapi.yaml'), 'utf8'));
const router = Router();

// Swagger caching (HTTP caching).
// The documentation only changes when the server restarts, so:
// 1. Cache-Control lets the browser reuse the docs for 10 minutes
//    without sending any request to the server.
// 2. After that, the browser asks again with the ETag it received (Express adds
//    ETags automatically). If nothing changed, the server replies
//    "304 Not Modified" with an empty body instead of resending everything.
// The docs are public and never contain a session cookie, so "public" is safe.
const DOCS_CACHE_SECONDS = 10 * 60;
function cacheDocs(req, res, next) {
  res.set('Cache-Control', `public, max-age=${DOCS_CACHE_SECONDS}`);
  next();
}
router.use(['/docs', '/openapi.json'], cacheDocs);

router.get('/openapi.json', (req, res) => res.json(spec));
// Swagger previews PNG responses using browser-generated blob image URLs.
router.use('/docs', (req, res, next) => {
  const policy = res.get('Content-Security-Policy');
  if (policy) {
    res.set(
      'Content-Security-Policy',
      policy.replace(/(^|;)img-src [^;]+/, (directive) => directive + ' blob:')
    );
  }
  next();
});
router.use(
  '/docs',
  swaggerUi.serve,
  swaggerUi.setup(spec, {
    customSiteTitle: 'LifeLink API docs',
    swaggerOptions: {
      withCredentials: true
    } // "Try it out" sends the session cookie
  })
);
module.exports = {
  docsRouter: router,
  spec
};
