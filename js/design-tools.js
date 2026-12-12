/* Design tools for AI assistants
 * ------------------------------------------------------------
 * The list of things an AI may do in the Design screen: make a design, pick a template, change
 * texts, place photos, look at the result and export it. Each entry is a name, a description
 * (written for the AI) and the inputs it takes.
 *
 * This one list is used in two places:
 *   - js/chat.js, the chat window inside the tool, which runs them directly;
 *   - mcp-server, the helper for ChatGPT / Claude. It reads this same file and offers the tools
 *     to ChatGPT; when ChatGPT calls one, the helper passes it to the open tool in your browser
 *     (the "bridge"), which runs it and sends the result back.
 * So a new design tool only has to be described here once.
 */
'use strict';
(function () {
  const str = (description) => ({ type: 'string', description });
  const num = (description) => ({ type: 'number', description });
  const FORMAT = { type: 'string', enum: ['post', 'square', 'portrait', 'story', 'carousel', 'reel', 'google', 'facebook', 'a6', 'a5', 'a4', 'a3'], description: 'post = Instagram 3:4 (recommended), square 1:1, portrait 4:5, story 9:16, carousel = several slides, reel = Reel cover + title card + end card, google = Google Business post, facebook = landscape post, a6/a5/a4/a3 = print' };
  const obj = (properties, required = []) => ({ type: 'object', properties, required });

  const DESIGN_TOOLS = [
    {
      name: 'list_templates',
      description: 'The house-style templates that can be applied to a page, with their ids. Carousel templates (c-…) are for carousels, Reel templates (r-…) for Reel pages.',
      params: obj({}),
    },
    {
      name: 'new_design',
      description: 'Make a new design (a new campaign with one page) and open it in the Design screen. Optionally pick a template, a headline and a post date. Returns the page with its elements. Next: place a photo, change texts, then render_page to look at it.',
      params: obj({
        format: FORMAT,
        name: str('Name of the campaign, e.g. "Zonnebrillen april"'),
        template: str('Template id from list_templates (default: a photo template that fits the format)'),
        slides: { type: 'integer', minimum: 2, maximum: 10, description: 'Only for carousel (default 4)' },
        headline: str('Text for the headline, if the template has one. Dutch, short; \\n for a new line.'),
        postDate: str('Planned post date YYYY-MM-DD'),
        theme: { type: 'string', enum: ['humor', 'family', 'only', 'customers', 'expert', 'sale'] },
      }, ['format']),
    },
    {
      name: 'open_design',
      description: 'Open an existing design in the Design screen (ids from list_designs).',
      params: obj({ campaignId: str(''), pageId: str('Optional: which page') }, ['campaignId']),
    },
    {
      name: 'add_page',
      description: 'Add a page to the open design: either a copy of the current page in another size ("same design, other size", e.g. a story version of a post), or a new page with a template.',
      params: obj({ format: FORMAT, copyCurrent: { type: 'boolean', description: 'true = copy the current page in the new size (default true)' }, template: str('Template id, only when copyCurrent is false') }, ['format']),
    },
    {
      name: 'apply_template',
      description: 'Apply a template to the current page. A photo already placed is kept.',
      params: obj({ template: str('Template id from list_templates') }, ['template']),
    },
    {
      name: 'get_current_page',
      description: 'The open page: size, theme, date, caption and all its elements (id, type, position, size, text, font, colour). Positions are in pixels of the real page; x/y is the top left corner.',
      params: obj({}),
    },
    {
      name: 'set_page_text',
      description: 'Change the text of a text element (id from get_current_page). \\n for a new line. Keep headlines short.',
      params: obj({ id: str(''), text: str('') }, ['id', 'text']),
    },
    {
      name: 'add_text',
      description: 'Add a new text to the current page. Default style is the house-style headline (Barlow Condensed bold, blue).',
      params: obj({
        text: str(''), x: num('Left, in page pixels'), y: num('Top, in page pixels'), w: num('Width'), size: num('Font size in page pixels'),
        color: str('Hex colour, e.g. #0062A4 (logo blue), #235A96, #E0A458 (gold), #FFFFFF'),
        font: { type: 'string', enum: ['Barlow Condensed', 'Barlow', 'Montserrat', 'Bebas Neue', 'Playfair Display', 'Caveat'] },
        weight: { type: 'integer', enum: [300, 400, 500, 600, 700, 800] }, align: { type: 'string', enum: ['left', 'center', 'right'] },
      }, ['text']),
    },
    {
      name: 'update_element',
      description: 'Move, resize or restyle an element of the current page (id from get_current_page). Only given fields change.',
      params: obj({
        id: str(''), x: num(''), y: num(''), w: num(''), h: num(''), size: num('Font size (texts)'), color: str('Hex colour (texts and shapes)'),
        font: str('Font family (texts)'), weight: { type: 'integer' }, align: { type: 'string', enum: ['left', 'center', 'right'] }, opacity: num('0 to 1'), rot: num('Rotation in degrees'),
      }, ['id']),
    },
    {
      name: 'delete_element',
      description: 'Remove an element from the current page.',
      params: obj({ id: str('') }, ['id']),
    },
    {
      name: 'set_page_info',
      description: 'Change the page name, background colour, planned post date, status or theme of the current page.',
      params: obj({ name: str(''), background: str('Hex colour'), postDate: str('YYYY-MM-DD'), status: { type: 'string', enum: ['todo', 'ready', 'posted'] }, theme: { type: 'string', enum: ['humor', 'family', 'only', 'customers', 'expert', 'sale'] } }),
    },
    {
      name: 'list_photos',
      description: 'Photos that can be placed: the photo inbox (the "Foto\'s" folder in the shared folder, e.g. from a phone) and the photos already in the open design.',
      params: obj({}),
    },
    {
      name: 'place_photo',
      description: 'Put a photo on the current page. By default it goes into the main empty photo frame. Give either an inbox file name or a photo id from list_photos.',
      params: obj({ inboxFile: str('File name from the photo inbox'), photoId: str('Id of a photo already in the design'), frameId: str('Optional: id of the image element to fill') }),
    },
    {
      name: 'render_page',
      description: 'Look at the current page: returns a picture of it (JPEG, about 1000 pixels). Use it to check your work.',
      params: obj({ maxSize: { type: 'integer', minimum: 300, maximum: 2000, description: 'Longest side in pixels (default 1000)' } }),
      image: true,
    },
    {
      name: 'export_page',
      description: 'Export the current page as a full-quality PNG into the "Exports" folder inside the shared folder (OneDrive), so it can be posted or printed. Returns the file name and a small preview.',
      params: obj({}),
      image: true,
    },
  ];
  if (typeof window !== 'undefined') window.DESIGN_TOOLS = DESIGN_TOOLS;
  if (typeof module !== 'undefined') module.exports = DESIGN_TOOLS;
})();
