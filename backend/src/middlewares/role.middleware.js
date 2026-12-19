// src/middlewares/role.middleware.js

/**
 * Autorise uniquement les rôles listés.
 * @param {...(string|string[])} allowedRoles
 */
function requireRoles(...allowedRoles) {
  const authorizedRoles = allowedRoles
    .flat()
    .map((role) => (typeof role === 'string' ? role.trim().toUpperCase() : ''))
    .filter(Boolean);

  return (req, res, next) => {
    if (!req.user || !req.user.role) {
      return res.status(401).json({
        message: 'Utilisateur non authentifié.',
      });
    }

    const userRole = String(req.user.role).trim().toUpperCase();

    if (authorizedRoles.length === 0 || !authorizedRoles.includes(userRole)) {
      return res.status(403).json({
        message: 'Action non autorisée pour votre rôle.',
      });
    }

    return next();
  };
}

module.exports = {
  requireRoles,
};