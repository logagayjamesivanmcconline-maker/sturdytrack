/* ==========================================================================
   api.js — StudyTrack REST client (adapter / wrapper)
   --------------------------------------------------------------------------
   Deliverable 11: Front-end ↔ Back-end integration (RESTful architecture).

   The rest of the front end never calls fetch() directly. It only uses the
   small public interface below (StudyTrackAPI), exactly like charts.js wraps
   Chart.js. If the API address or the transport changes, only this file changes.

   REST rules followed by this client
     • Resources are nouns in the URL (/students, /grades) – the HTTP method is the verb
         GET read · POST create · PUT replace/set · PATCH partial update · DELETE remove
     • Stateless: every request carries its own  Authorization: Bearer <JWT>  header
     • JSON in, JSON out; HTTP status codes tell what happened (200, 201, 204, 4xx, 5xx)
   ========================================================================== */
const StudyTrackAPI = (() => {

  /* Same origin when the page is served by the Node server; absolute URL if index.html was opened from disk */
  const BASE = window.STUDYTRACK_API_BASE ||
    (location.protocol === 'file:' ? 'http://localhost:3000/api/v1' : '/api/v1');

  const TOKEN_KEY = 'studytrack.token';          // sessionStorage: cleared when the tab is closed
  let token = null;
  try { token = sessionStorage.getItem(TOKEN_KEY); } catch (e) { /* storage unavailable */ }

  let unauthorizedHandler = () => {};

  /* An error that carries the HTTP status and the server's message */
  class ApiError extends Error {
    constructor(status, code, message, details) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.code = code;
      this.details = details;
    }
  }

  function setToken(value) {
    token = value;
    try {
      if (value) sessionStorage.setItem(TOKEN_KEY, value);
      else sessionStorage.removeItem(TOKEN_KEY);
    } catch (e) { /* storage unavailable */ }
  }

  function queryString(query) {
    const parts = Object.entries(query || {})
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
    return parts.length ? `?${parts.join('&')}` : '';
  }

  /* The one place where HTTP happens */
  async function request(method, path, { query, body, auth = true } = {}) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (auth && token) headers.Authorization = `Bearer ${token}`;

    let res;
    try {
      res = await fetch(`${BASE}${path}${queryString(query)}`, {
        method, headers, body: body !== undefined ? JSON.stringify(body) : undefined
      });
    } catch (err) {
      throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the StudyTrack server. Is it running (npm start)?');
    }

    if (res.status === 204) return null;

    let data = null;
    try { data = await res.json(); } catch (e) { /* empty or non-JSON body */ }

    if (!res.ok) {
      const e = (data && data.error) || {};
      const err = new ApiError(res.status, e.code || 'HTTP_ERROR', e.message || `Request failed (${res.status}).`, e.details);
      if (res.status === 401 && auth && token) { setToken(null); unauthorizedHandler(err); }   // expired / invalid token
      throw err;
    }
    return data;
  }

  const get  = (path, query)       => request('GET',    path, { query });
  const post = (path, body)        => request('POST',   path, { body });
  const put  = (path, body, query) => request('PUT',    path, { body, query });
  const patch = (path, body, query) => request('PATCH', path, { body, query });
  const del  = (path, query)       => request('DELETE', path, { query });
  const id = value => encodeURIComponent(value);

  return {
    ApiError,
    baseUrl: BASE,

    /* ---- session ---- */
    hasToken: () => !!token,
    onUnauthorized(fn) { unauthorizedHandler = fn; },
    async login(username, password, role) {
      const data = await request('POST', '/auth/login', { body: { username, password, role }, auth: false });
      setToken(data.token);
      return data;
    },
    me:     () => get('/auth/me'),
    logout: () => setToken(null),

    /* ---- reference data ---- */
    meta:     () => get('/meta'),
    courses:  () => get('/courses'),
    sections: () => get('/sections'),
    schedule: () => get('/schedule'),

    /* ---- students ---- */
    students:      query => get('/students', query),
    createStudent: data  => post('/students', data),
    updateStudent: (studentId, data) => patch(`/students/${id(studentId)}`, data),
    deleteStudent: studentId => del(`/students/${id(studentId)}`),

    /* ---- grades ---- */
    grades: query => get('/grades', query),
    /* Save a whole class sheet: entries = [{ studentId, midterm, final }] (null clears a grade) */
    saveGradeSheet: (courseCode, semester, entries) =>
      patch(`/courses/${id(courseCode)}/grades`, { entries }, { semester }),
    saveGrade: (studentId, courseCode, semester, data) =>
      put(`/students/${id(studentId)}/grades/${id(courseCode)}`, data, { semester }),

    /* ---- assignments & submissions ---- */
    assignments:      query => get('/assignments', query),
    createAssignment: data  => post('/assignments', data),
    deleteAssignment: assignmentId => del(`/assignments/${id(assignmentId)}`),
    submissions:      query => get('/submissions', query),
    assignmentSubmissions: assignmentId => get(`/assignments/${id(assignmentId)}/submissions`),
    setSubmission: (assignmentId, studentId, status) =>
      put(`/assignments/${id(assignmentId)}/submissions/${id(studentId)}`, { status }),
    submitAssignmentFile: (assignmentId, fileName, mimeType, dataBase64) =>
      post(`/assignments/${id(assignmentId)}/submit`, { fileName, mimeType, dataBase64 }),
    unsubmitAssignment: assignmentId => del(`/assignments/${id(assignmentId)}/submit`),
    /* the handed-in file as a Blob (to preview it or to save it) */
    async fetchSubmissionFile(assignmentId, studentId) {
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      let res;
      try { res = await fetch(`${BASE}/assignments/${id(assignmentId)}/submissions/${id(studentId)}/file`, { headers }); }
      catch (err) { throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the StudyTrack server. Is it running (npm start)?'); }
      if (!res.ok) {
        let message = `Could not open the file (${res.status}).`;
        try { const data = await res.json(); message = data.error?.message || message; } catch (_) {}
        throw new ApiError(res.status, 'DOWNLOAD_ERROR', message);
      }
      return res.blob();
    },
    async downloadSubmissionFile(assignmentId, studentId, fileName) {
      const blob = await this.fetchSubmissionFile(assignmentId, studentId);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url; link.download = fileName || 'submission';
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },

    /* ---- announcements ---- */
    announcements:      () => get('/announcements'),
    createAnnouncement: data => post('/announcements', data),
    deleteAnnouncement: announcementId => del(`/announcements/${id(announcementId)}`),

    /* ---- notifications ---- */
    notifications:           () => get('/notifications'),
    markNotificationRead:    notificationId => patch(`/notifications/${id(notificationId)}`, { isRead: true }),
    markAllNotificationsRead: () => patch('/notifications', { isRead: true }),

    /* ---- reports ---- */
    reportOverview: semester => get('/reports/overview', { semester }),     // everything the reports page needs, split per section
    reportSummary:  semester => get('/reports/summary',  { semester }),
    reportCourses:  semester => get('/reports/courses',  { semester }),
    reportSections: semester => get('/reports/sections', { semester })
  };
})();
