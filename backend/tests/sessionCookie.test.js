'use strict';

// Check the real environment-to-cookie configuration without using a database.
test.each([
  ['production', true],
  ['development', false]
])('%s sets the Secure cookie flag to %s', (environment, expectedSecure) => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = environment;
  let options;
  try {
    jest.isolateModules(() => {
      jest.doMock('express-session', () => {
        const factory = jest.fn((value) => {
          options = value;
          return () => {};
        });
        factory.Store = class {};
        return factory;
      });
      jest.doMock('../src/BLL/sessions.bll', () => ({}));
      const { sessionMiddleware } = require('../src/PL/session');
      sessionMiddleware();
    });
    expect(options.cookie).toMatchObject({
      secure: expectedSecure,
      httpOnly: true,
      sameSite: 'strict',
      path: '/api'
    });
    expect(options.saveUninitialized).toBe(false);
    const header = require('cookie').serialize(
      'll_session',
      'test-session',
      options.cookie
    );
    expect(header.includes('; Secure')).toBe(expectedSecure);
    expect(header).toContain('; HttpOnly');
    expect(header).toContain('; SameSite=Strict');
  } finally {
    process.env.NODE_ENV = previous;
    jest.dontMock('express-session');
    jest.dontMock('../src/BLL/sessions.bll');
  }
});
