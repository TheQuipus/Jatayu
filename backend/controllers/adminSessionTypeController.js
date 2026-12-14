import defaultSessionTypeService, { SessionTypeError } from '../services/admin/sessionTypeService.js';

function handleSessionTypeError(res, error, fallbackMessage) {
  if (error instanceof SessionTypeError) {
    return res.status(error.status).json({
      message: error.message,
      code: error.code,
      details: error.details,
    });
  }
  console.error(fallbackMessage, error);
  return res.status(500).json({ message: fallbackMessage, error: error.message });
}

export function createAdminSessionTypeController(service = defaultSessionTypeService) {
  return {
    listAdminSessionTypes: async (req, res) => {
      try {
        const result = await service.listSessionTypes({
          search: req.query.search,
          status: req.query.status,
          page: req.query.page,
          limit: req.query.limit,
        });
        return res.status(200).json(result);
      } catch (error) {
        return handleSessionTypeError(res, error, 'Server error retrieving session types');
      }
    },

    createAdminSessionType: async (req, res) => {
      try {
        const sessionType = await service.createSessionType(req.body, req.admin);
        return res.status(201).json({ sessionType });
      } catch (error) {
        return handleSessionTypeError(res, error, 'Server error creating session type');
      }
    },

    updateAdminSessionType: async (req, res) => {
      try {
        const sessionType = await service.updateSessionType(req.params.sessionTypeId, req.body, req.admin);
        return res.status(200).json({ sessionType });
      } catch (error) {
        return handleSessionTypeError(res, error, 'Server error updating session type');
      }
    },

    toggleAdminSessionTypeStatus: async (req, res) => {
      try {
        const sessionType = await service.toggleSessionTypeStatus(
          req.params.sessionTypeId,
          req.body?.status,
          req.admin,
        );
        return res.status(200).json({ sessionType });
      } catch (error) {
        return handleSessionTypeError(res, error, 'Server error updating session type status');
      }
    },

    deleteAdminSessionType: async (req, res) => {
      try {
        const result = await service.deleteSessionType(req.params.sessionTypeId, req.admin);
        return res.status(200).json(result);
      } catch (error) {
        return handleSessionTypeError(res, error, 'Server error deleting session type');
      }
    },

    listSessionTypeAuditLogs: async (req, res) => {
      try {
        const logs = await service.listSessionTypeAuditLogs({
          sessionTypeId: req.query.sessionTypeId,
          limit: req.query.limit,
        });
        return res.status(200).json({ logs });
      } catch (error) {
        return handleSessionTypeError(res, error, 'Server error retrieving session type audit logs');
      }
    },

    listPublicActiveSessionTypes: async (req, res) => {
      try {
        const onlySupported = req.query.supported === 'true';
        const sessionTypes = await service.listActiveSessionTypes({ onlySupported });
        return res.status(200).json({ sessionTypes });
      } catch (error) {
        return handleSessionTypeError(res, error, 'Server error retrieving active session types');
      }
    },
  };
}

const controller = createAdminSessionTypeController();
export const {
  listAdminSessionTypes,
  createAdminSessionType,
  updateAdminSessionType,
  toggleAdminSessionTypeStatus,
  deleteAdminSessionType,
  listSessionTypeAuditLogs,
  listPublicActiveSessionTypes,
} = controller;
