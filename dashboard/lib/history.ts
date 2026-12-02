/** The list of past audits (it shows every lead's name and site) is off unless SHOW_HISTORY=true. */
export const historyVisible = () => process.env.SHOW_HISTORY === 'true';
