const { AppError } = require('../utils/errors');

function requireRoles(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError(401, 'Authentication required'));
    }
    const hasRole = req.user.roles.some((r) => allowedRoles.includes(r));
    if (!hasRole) {
      return next(
        new AppError(
          403,
          `Forbidden: requires one of roles [${allowedRoles.join(', ')}]`
        )
      );
    }
    return next();
  };
}

module.exports = { requireRoles };
