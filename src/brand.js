'use strict';

// Per-repository constants. tools/build.js rewrites the values for each
// language edition (repository name, default language, hosting page).
const brand = {
  NAME: 'Discord Ticket Bot',
  REPO: 'discord-ticket-bot',
  REPO_URL: 'https://github.com/ACL-Cloud/discord-ticket-bot',
  DEFAULT_LANGUAGE: 'en',
  HOSTING_URL: 'https://aclclouds.com/en/bots'
};

/**
 * Hosting link with UTM tags, so visits coming from the bot can be told apart.
 * @param {string} medium e.g. "help" or "transcript"
 */
brand.hostingLink = (medium) =>
  `${brand.HOSTING_URL}?utm_source=discord-bot&utm_medium=${encodeURIComponent(medium)}&utm_campaign=${brand.REPO}`;

module.exports = Object.freeze(brand);
