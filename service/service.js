const Service = require('webos-service');
const methods = require('./methods');
const service = new Service('com.homecinema.nas.service');

for (const name of Object.keys(methods)) {
  service.register(name, async (message) => {
    try {
      message.respond({ returnValue: true, ...await methods[name](message.payload || {}) });
    } catch (e) {
      message.respond({ returnValue: false, errorText: String(e.message || e) });
    }
  });
}
