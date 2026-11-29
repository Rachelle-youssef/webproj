'use strict';
class EmailPreferencesDTO {
  constructor({ notifications, urgent_alerts }) {
    this.notifications = notifications;
    this.urgent_alerts = urgent_alerts;
  }
}
class EmailTokenDTO {
  constructor({ token, new_password }) {
    this.token = token;
    this.new_password = new_password;
  }
}
module.exports = { EmailPreferencesDTO, EmailTokenDTO };
