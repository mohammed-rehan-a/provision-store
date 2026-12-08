const { createHandler } = require("../server");

const handler = createHandler();

module.exports = (req, res) => handler(req, res);
