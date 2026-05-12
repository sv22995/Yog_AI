(function () {
  function api(path, options) {
    var o = options || {};
    o.credentials = 'include';
    if (!o.headers) o.headers = {};
    if (o.body && typeof o.body === 'object' && !(o.body instanceof FormData)) {
      o.body = JSON.stringify(o.body);
      o.headers['Content-Type'] = 'application/json';
    }
    return fetch(path, o).then(function (res) {
      return res.text().then(function (raw) {
        var data = {};
        if (raw && raw.trim()) {
          try {
            data = JSON.parse(raw);
          } catch (e) {
            data = { error: raw };
          }
        }
        if (!res.ok) {
          var msg =
            (data && data.error) ||
            (res.status === 404
              ? 'API not found. Start app with npm start and open http://localhost:3000'
              : res.statusText || 'Request failed');
          var err = new Error(msg);
          err.status = res.status;
          err.data = data;
          throw err;
        }
        return data;
      });
    }).catch(function (e) {
      if (e && e.status) throw e;
      throw new Error('Cannot reach server. Run npm start and open http://localhost:3000');
    });
  }

  window.YogaiAuth = {
    api: api,

    me: function () {
      return api('/api/me').catch(function () {
        return null;
      });
    },

    requireLogin: function (nextPage) {
      var name = nextPage || (location.pathname.split('/').pop() || 'index.html');
      return api('/api/me').catch(function () {
        location.href =
          'login.html?next=' + encodeURIComponent(name);
        throw new Error('redirect login');
      });
    },

    fetchProfile: function () {
      return api('/api/profile');
    },

    saveProfilePatch: function (partial) {
      return api('/api/profile', { method: 'PUT', body: partial });
    },

    login: function (username, password) {
      return api('/api/login', { method: 'POST', body: { username: username, password: password } });
    },

    register: function (username, password) {
      return api('/api/register', { method: 'POST', body: { username: username, password: password } });
    },

    logout: function () {
      return api('/api/logout', { method: 'POST', body: {} });
    },
  };
})();
