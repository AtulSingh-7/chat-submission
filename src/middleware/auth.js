const userRepository = require('../repositories/userRepository');

function parseUserId(headerValue) {
  if (headerValue == null || headerValue === '') {
    return null;
  }

  const rawValue = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  const userId = Number.parseInt(rawValue, 10);

  if (!Number.isInteger(userId) || userId <= 0) {
    return null;
  }

  return userId;
}

async function authMiddleware(req, res, next) {
  const userId = parseUserId(req.headers['x-user-id']);

  if (userId == null) {
    return res.status(401).json({ message: 'Unauthorized' });
  }

  try {
    const userExists = await userRepository.exists(userId);

    if (!userExists) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    req.userId = userId;
    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = authMiddleware;
