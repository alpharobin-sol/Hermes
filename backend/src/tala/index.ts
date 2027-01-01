import { createHash, timingSafeEqual } from 'crypto';
import { Bot, Context, InlineKeyboard, webhookCallback } from 'grammy';
import type { ChatMember, ChatPermissions, Message, MessageEntity, User, UserFromGetMe } from 'grammy/types';
import type { RequestHandler } from 'express';
import { logger } from '../utils/logger';
import { answer, answersEnabled, mayAnswer, Question } from './answers';
import { groupLink, hasClaimLink, impersonates, inspect, setGroupUsername, Strikes } from './spam';
import { linkTelegramChat, routeNames, setBotUsername, telegramWatching, unlinkTelegramChat } from '../services/telegram-alerts';
import { BuyFeed, defaultMint, jupiterQuote, shortAddress, validMint } from './buys';
import { Cooldown, Filters, LINK_COMMANDS, linkRequest, linkText } from './keywords';
import { oldSettings, talaEnv } from './settings';

/**
 * TALA (named Tala until 9 Dec 2026, the owner's call; the code, its folder and its settings keep the old name)
 * The Hermes Telegram group's moderator bot. Its handle is whatever bot TELEGRAM_BOT_TOKEN belongs to: the alert
 * links read it from Telegram at start, so a new bot needs only its token. Tala
 * welcomes members, keeps scams out, answers questions about Hermes and posts the token's buys.
 *
 * - Welcome: a new member can't post until they tap "I'm human" under Tala's welcome, within 5 minutes. Spam
 *   accounts don't, and are removed. A bot added by anyone but an admin is removed at once.
 * - Anti-spam: scam patterns are deleted (seed phrases, "validate your wallet", fake airdrops, "DM me", promised
 *   profits), as are links to other Telegram groups, posts made as a channel, and, for a member's first day, links
 *   and forwards. Names made to look like Hermes staff are banned. Each removal is a strike: a warning, then a
 *   day's mute, then a ban. A newcomer posting a scam is banned at once. Flooding (more than 6 messages in 10
 *   seconds) mutes for 10 minutes. Admins are never touched, nor are bots an admin added (a buy bot posts links
 *   by design), since a bot anyone else adds is banned on arrival.
 * - Answers: Tala answers when mentioned, replied to or asked with /ask, and without a tag when a member asks a
 *   question or is stuck. Claude stays quiet when an untagged question isn't for Tala. Answers come from Claude
 *   (answers.ts).
 * - Buys: once an admin sends /buys in a topic, Tala posts each buy of the Hermes token there (buys.ts).
 * - Links: /links, /app, /docs, /api, /routes, /x and /ca, and the same from a member's short request ("link?",
 *   "where are the docs"). Admins add their own keyword replies with /filter (keywords.ts).
 *
 * Telegram delivers updates to a webhook on the API (POST /telegram/webhook), checked by a secret header, so a
 * redeploy hands over cleanly. Tala works only in the group TELEGRAM_GROUP_ID names and stays quiet anywhere else.
 * Needs TELEGRAM_BOT_TOKEN, and admin rights in the group to delete messages and ban users.
 */

const TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
// The group's id, forgiving quotes and spaces pasted with it, and a missing minus: a group's id is always negative.
// NaN when it isn't a number.
const GROUP_ID_RAW = (process.env.TELEGRAM_GROUP_ID ?? '').replace(/["'\s]/g, '');
const GROUP_ID = GROUP_ID_RAW ? -Math.abs(Number(GROUP_ID_RAW)) : null;

// What /status shows when the group id doesn't arrive: the names (never the values) of settings that look like it,
// so a typo or a setting on the wrong service shows up
function groupIdProblem(here: number): string {
  if (process.env.TELEGRAM_GROUP_ID !== undefined && !GROUP_ID_RAW) return `TELEGRAM_GROUP_ID: set but empty. Set it to ${here} on Render.`;
  if (GROUP_ID !== null && Number.isNaN(GROUP_ID)) return `TELEGRAM_GROUP_ID: not a number. Set it to ${here} on Render, nothing else in the value.`;
  const lookalikes = Object.keys(process.env).filter((key) => /tele|group|chat/i.test(key) && key !== 'TELEGRAM_BOT_TOKEN');
  return [
    `TELEGRAM_GROUP_ID: not set. Set it to ${here} on Render, on the hermes-api service, then Save, rebuild and deploy.`,
    lookalikes.length
      ? `Settings I can see with similar names: ${lookalikes.map((key) => JSON.stringify(key)).join(', ')}. The name must be exactly "TELEGRAM_GROUP_ID".`
      : 'I see no setting with a similar name, so it is on another service or wasn\'t saved and deployed.',
  ].join('\n');
}
const AUTO_ANSWER = talaEnv('AUTO_ANSWER') !== 'false';
const WEBHOOK_PATH = '/telegram/webhook';

const VERIFY_MS = 5 * 60_000;
const NEWCOMER_MS = 24 * 60 * 60_000;
const WARNING_LIFE_MS = 60_000;
const WELCOME_LIFE_MS = 10 * 60_000;
const ADMIN_CACHE_MS = 10 * 60_000;
// Telegram's own senders: channel posts relayed into a linked group, and admins posting anonymously
const TELEGRAM_SERVICE = 777000;
const ANONYMOUS_ADMIN = 1087968824;

const SILENT: ChatPermissions = {
  can_send_messages: false,
  can_send_audios: false,
  can_send_documents: false,
  can_send_photos: false,
  can_send_videos: false,
  can_send_video_notes: false,
  can_send_voice_notes: false,
  can_send_polls: false,
  can_send_other_messages: false,
  can_add_web_page_previews: false,
};

// Every right set to true lifts a restriction: the member is a plain "member" again and follows the group's own
// permissions. Anything less leaves them "restricted", and Telegram keeps that through leaving and rejoining.
const FREE: Required<ChatPermissions> = {
  can_send_messages: true,
  can_send_audios: true,
  can_send_documents: true,
  can_send_photos: true,
  can_send_videos: true,
  can_send_video_notes: true,
  can_send_voice_notes: true,
  can_send_polls: true,
  can_send_other_messages: true,
  can_add_web_page_previews: true,
  can_react_to_messages: true,
  can_change_info: true,
  can_invite_users: true,
  can_pin_messages: true,
  can_manage_topics: true,
  can_edit_tag: true,
};

// In the group: a member, an admin, or restricted while still in it
const inChat = (member: ChatMember) =>
  member.status === 'member' || member.status === 'administrator' || member.status === 'creator' || (member.status === 'restricted' && member.is_member);
// A mute with an end date lasts through leaving and rejoining. Any other restriction is a welcome check's, or one
// left from before, so whoever joins with it gets a fresh check.
const mutedUntilLater = (member: ChatMember) => member.status === 'restricted' && member.until_date > Math.floor(Date.now() / 1000);

// A question or a call for help, for answering without a tag: a question mark, a question word to start, or a
// member who is stuck. In the Hermes group nearly every question is about Hermes, so no topic word is needed:
// Claude reads each one and stays quiet when it isn't for Tala (NO_REPLY in answers.ts).
const QUESTION =
  /\?|^(how|hows|how's|what|whats|what's|why|when|wen|where|which|who|whom|whose|is|are|am|was|were|can|could|does|do|did|has|have|should|will|would|may|anyone|any|pls|please|help)\b|\b(help|how (do|can|to)|can'?t|cannot|unable|stuck|not working|doesn'?t work|isn'?t working|didn'?t work|error|failed|fails|issue|problem|confused|explain)\b/i;

// In a group with topics, a message in a topic arrives as a "reply" to the topic's first message even when the
// member replied to no one. Only a reply to a member's own message counts.
const realReply = (message: Message) =>
  !!message.reply_to_message && !message.reply_to_message.forum_topic_created && message.reply_to_message.message_id !== message.message_thread_id;

// A message that tags someone else is for them, not for Tala
const tagsSomeoneElse = (message: Message, me: string) =>
  (message.entities ?? []).some(
    (entity) =>
      entity.type === 'text_mention' ||
      (entity.type === 'mention' && message.text!.slice(entity.offset, entity.offset + entity.length).toLowerCase() !== me)
  );

const name = (user: User) => [user.first_name, user.last_name].filter(Boolean).join(' ') || user.username || 'there';

// A tag that notifies the member and opens their profile: @username when they have one, else their name. Sent as an
// entity, so no name can break the message's formatting.
function tag(user: User): { text: string; entity: MessageEntity } {
  const text = user.username ? `@${user.username}` : name(user);
  return { text, entity: { type: 'text_mention', offset: 0, length: text.length, user } };
}

// A message that starts "Welcome, <tag>", with the tag as an entity at its place
function greeting(user: User, rest: string): { text: string; entities: MessageEntity[] } {
  const who = tag(user);
  const head = 'Welcome, ';
  return { text: `${head}${who.text}${rest}`, entities: [{ ...who.entity, offset: head.length }] };
}

const checkText = (user: User) => greeting(user, '. Tap the button below within 5 minutes to start chatting.');

// answering: whether Tala answers questions (an ANTHROPIC_API_KEY is set)
function welcomeText(user: User, answering: boolean): { text: string; entities: MessageEntity[] } {
  const message = greeting(
    user,
    [
      '.',
      '',
      'Hermes compares live Solana yields and rates every route for safety. You deposit from your own wallet.',
      '',
      'App: hermesagg.xyz/app',
      '',
      answering ? 'Questions? Ask in the Support topic and I\'ll answer.' : 'Questions? Ask in the Support topic.',
      '',
      'Admins never DM first. Never share your seed phrase or private key.',
    ].join('\n')
  );
  // The app's address stays a link: given entities of its own, a message may not get its links found for it
  const app = 'hermesagg.xyz/app';
  message.entities.push({ type: 'url', offset: message.text.indexOf(app), length: app.length });
  return message;
}

const SUPERGROUP_NOTE = [
  'Admins: I can\'t hold new members back until they tap the welcome button. Telegram allows that only in supergroups.',
  '',
  'Open the group\'s settings and set Chat history for new members to Visible. Telegram upgrades the group and gives it a new id, which I\'ll post here. Set TELEGRAM_GROUP_ID to it on Render.',
].join('\n');

const RIGHTS_NOTE =
  'Admins: I can\'t hold new members back until they tap the welcome button. Make me an admin with Ban users and Delete messages.';

const RULES_TEXT = [
  'Hermes group rules:',
  '',
  '1. Stay on Hermes and Solana yield. Be kind.',
  '2. No scams, no promotion, no links to other groups.',
  '3. New members can post links and forwards after their first day.',
  '4. Admins never DM first. Never share a seed phrase or private key.',
  '',
  'Removed messages count as strikes: a warning, then a day\'s mute, then a ban.',
].join('\n');

function helpText(answering: boolean): string {
  return [
    'I am Tala, the Hermes group\'s moderator. I welcome new members and keep scams out.',
    '',
    answering
      ? 'Ask anything about Hermes in the group and I\'ll answer. No need to tag me. To be sure I see it, mention me, reply to me or use /ask.'
      : 'For questions about Hermes, start with the Docs.',
    '/links has every Hermes link. /app, /docs, /api, /routes and /x send one.',
    '/rules shows the group rules.',
    'Admins: /status checks my setup, /buys posts token buys in a topic, /filter <word> <reply> adds a keyword reply (/filters lists them, /unfilter <word> removes one).',
    '',
    'Docs: hermesagg.xyz/docs',
  ].join('\n');
}

// What a linked chat hears about
function alertsText(lists: { routes: string[]; held: string[] }, lead: string): string {
  const lines = [lead];
  if (lists.held.length > 0) lines.push(`Your positions: ${routeNames(lists.held).join(', ')}`);
  const watched = lists.routes.filter((id) => !lists.held.includes(id));
  if (watched.length > 0) lines.push(`Routes you watch: ${routeNames(watched).join(', ')}`);
  if (lists.held.length === 0 && watched.length === 0) lines.push('No routes yet. Tap the bell under a route in Hermes, or turn on alerts for your positions in Portfolio.');
  lines.push(
    '',
    'Tala messages you here when a rate falls, a better top rated route opens, a token trades below its value, deposits leave, a reserve is nearly all borrowed, or a route leaves Top rated. At most one alert of each kind per route a day.',
    '',
    '/alerts lists them, /stop turns them off.'
  );
  return lines.join('\n');
}

export interface TalaOptions {
  token: string;
  groupId: number | null;
  botInfo?: UserFromGetMe; // given in tests, so the bot doesn't call getMe
  ask?: (question: Question) => Promise<string | null>; // given in tests in place of Claude
  autoAnswer?: boolean;
  buyFeed?: BuyFeed | null; // the token's buys, posted in a topic
  filters?: Filters; // admins' keyword replies (in tests, one that keeps nothing)
}

/**
 * Tala's bot with every handler. The webhook and startup below wire it to Telegram.
 */
export function createTalaBot(options: TalaOptions): Bot {
  const bot = new Bot(options.token, options.botInfo ? { botInfo: options.botInfo } : undefined);
  const ask = options.ask ?? answer;
  const answering = () => !!options.ask || answersEnabled();
  const autoAnswer = options.autoAnswer ?? AUTO_ANSWER;
  const strikes = new Strikes();
  const verifiedAt = new Map<number, number>(); // when each newcomer passed the welcome check
  const pending = new Map<string, NodeJS.Timeout>(); // welcome checks waiting for a tap
  const admins = new Map<number, { ids: Set<number>; names: Set<string>; at: number }>();

  let migratedTo: number | null = null; // the group's new id, once it became a supergroup
  const toldAdmins = new Set<string>(); // setup notes already posted, once each
  const checkedJoins = new Map<string, number>(); // a join arrives twice: as a member update and as a chat notice
  const inGroup = (chatId: number) => options.groupId !== null && (chatId === options.groupId || chatId === migratedTo);
  const buys = options.buyFeed ?? null;
  buys?.attach(bot.api);
  const filters = options.filters ?? new Filters();
  const cooldown = new Cooldown();
  // The token's mint for /ca: the one the buys feed follows, else the one Render names
  const mintNow = () => buys?.current()?.mint ?? defaultMint();

  async function adminsOf(ctx: Context, chatId: number) {
    const known = admins.get(chatId);
    if (known && Date.now() - known.at < ADMIN_CACHE_MS) return known;
    const list = await ctx.api.getChatAdministrators(chatId);
    const fresh = {
      ids: new Set(list.map((member) => member.user.id)),
      names: new Set(list.filter((member) => !member.user.is_bot).map((member) => name(member.user).toLowerCase())),
      at: Date.now(),
    };
    admins.set(chatId, fresh);
    return fresh;
  }

  async function isAdmin(ctx: Context, chatId: number, user: User): Promise<boolean> {
    if (user.id === TELEGRAM_SERVICE || user.id === ANONYMOUS_ADMIN || user.id === ctx.me.id) return true;
    return (await adminsOf(ctx, chatId)).ids.has(user.id);
  }

  // A name made to look like staff, or copying an admin's name
  async function impostor(ctx: Context, chatId: number, user: User): Promise<boolean> {
    const display = name(user);
    if (impersonates(`${display} ${user.username ?? ''}`)) return true;
    return (await adminsOf(ctx, chatId)).names.has(display.toLowerCase());
  }

  const quietly = (task: Promise<unknown>) => task.catch((error) => logger.debug(`Tala: ${error instanceof Error ? error.message : error}`));

  async function warn(ctx: Context, chatId: number, text: string) {
    const sent = await ctx.api.sendMessage(chatId, text);
    setTimeout(() => quietly(ctx.api.deleteMessage(chatId, sent.message_id)), WARNING_LIFE_MS);
  }

  async function ban(ctx: Context, chatId: number, user: User, why: string) {
    logger.info(`Tala banned ${user.id} (${name(user)}): ${why}`);
    await ctx.api.banChatMember(chatId, user.id);
  }

  async function mute(ctx: Context, chatId: number, user: User, ms: number, why: string) {
    logger.info(`Tala muted ${user.id} (${name(user)}) for ${ms / 60_000} min: ${why}`);
    await ctx.api.restrictChatMember(chatId, user.id, SILENT, { until_date: Math.floor((Date.now() + ms) / 1000) });
  }

  // ---------- Joining ----------

  // The welcome check for one new member. Telegram reports a join twice, as a member update (sent only to admin
  // bots) and as a notice in the chat, and either can arrive alone, so both lead here and the second is skipped.
  async function checkNewcomer(ctx: Context, chatId: number, user: User, addedBy: User | undefined) {
    const key = `${chatId}:${user.id}`;
    if (Date.now() - (checkedJoins.get(key) ?? 0) < 2 * 60_000) return;
    checkedJoins.set(key, Date.now());
    if (checkedJoins.size > 10_000) checkedJoins.delete(checkedJoins.keys().next().value!);

    // A bot an admin added is trusted. Every person gets the check, whoever added them.
    if (user.is_bot) {
      const byAdmin = addedBy && addedBy.id !== user.id && (await isAdmin(ctx, chatId, addedBy));
      if (!byAdmin) await ban(ctx, chatId, user, 'a bot added by a member');
      return;
    }
    if (await impostor(ctx, chatId, user)) return ban(ctx, chatId, user, 'a name made to look like Hermes staff');

    try {
      await ctx.api.restrictChatMember(chatId, user.id, SILENT);
    } catch (error) {
      // A basic group can't hold members back, nor can Tala without admin rights. Welcome them anyway, and tell
      // the admins once what to change.
      const why = error instanceof Error ? error.message : String(error);
      logger.warn(`Tala could not hold back ${user.id} in ${chatId}: ${why}`);
      const welcome = welcomeText(user, answering());
      await quietly(ctx.api.sendMessage(chatId, welcome.text, { entities: welcome.entities, link_preview_options: { is_disabled: true } }));
      const note = /supergroup/i.test(why) ? SUPERGROUP_NOTE : /rights|admin/i.test(why) ? RIGHTS_NOTE : null;
      if (note && !toldAdmins.has(note)) {
        toldAdmins.add(note);
        await quietly(ctx.api.sendMessage(chatId, note));
      }
      return;
    }
    const keyboard = new InlineKeyboard().text("I'm human", `verify:${user.id}`);
    const check = checkText(user);
    const sent = await ctx.api.sendMessage(chatId, check.text, { entities: check.entities, reply_markup: keyboard });
    clearTimeout(pending.get(key));
    pending.set(
      key,
      setTimeout(async () => {
        pending.delete(key);
        logger.info(`Tala removed ${user.id} (${name(user)}): no tap on the welcome check`);
        // A ban then an unban removes them and lets them join again later
        await quietly(ctx.api.banChatMember(chatId, user.id));
        await quietly(ctx.api.unbanChatMember(chatId, user.id, { only_if_banned: true }));
        await quietly(ctx.api.deleteMessage(chatId, sent.message_id));
      }, VERIFY_MS)
    );
  }

  // A join is anyone not in the chat before and in it now. Someone who rejoins after a restriction comes back still
  // "restricted", so that counts too. A member who left while muted comes back muted and stays that way.
  bot.on('chat_member', async (ctx) => {
    const update = ctx.chatMember;
    if (!inGroup(update.chat.id)) return;
    const joined = !inChat(update.old_chat_member) && inChat(update.new_chat_member);
    if (joined && !mutedUntilLater(update.new_chat_member)) {
      await checkNewcomer(ctx, update.chat.id, update.new_chat_member.user, update.from);
    }
  });

  // The button carries the member's id, so it still works after a restart has forgotten the pending check
  bot.callbackQuery(/^verify:(\d+)$/, async (ctx) => {
    const memberId = Number(ctx.match[1]);
    const chatId = ctx.chat?.id;
    if (!chatId || !inGroup(chatId)) {
      await ctx.answerCallbackQuery();
      return;
    }
    if (ctx.from.id !== memberId) {
      await ctx.answerCallbackQuery({ text: 'This button is for the new member.' });
      return;
    }
    const key = `${chatId}:${memberId}`;
    clearTimeout(pending.get(key));
    pending.delete(key);
    // Only the welcome check's own restriction is lifted: it has no end date, where a mute has one
    const member = await ctx.api.getChatMember(chatId, memberId);
    if (member.status !== 'restricted' || member.until_date !== 0 || member.can_send_messages) {
      await ctx.answerCallbackQuery({ text: member.status === 'restricted' ? 'You are muted for now.' : 'You are already in.' });
      return;
    }
    // Back to what the group lets every member do: the restriction lifted, not replaced by the group's permissions
    await ctx.api.restrictChatMember(chatId, memberId, FREE);
    verifiedAt.set(memberId, Date.now());
    if (verifiedAt.size > 10_000) verifiedAt.delete(verifiedAt.keys().next().value!);
    await ctx.answerCallbackQuery({ text: 'Welcome to Hermes.' });
    const messageId = ctx.callbackQuery.message?.message_id;
    if (messageId) {
      const welcome = welcomeText(ctx.from, answering());
      await quietly(ctx.api.editMessageText(chatId, messageId, welcome.text, { entities: welcome.entities, link_preview_options: { is_disabled: true } }));
      setTimeout(() => quietly(ctx.api.deleteMessage(chatId, messageId)), WELCOME_LIFE_MS);
    }
    logger.info(`Tala let in ${memberId} (${name(ctx.from)})`);
  });

  // ---------- Groups Tala doesn't belong to ----------

  // Tala stays, but does nothing there beyond the buys an admin of the Hermes group sets up. Leaving could lose the
  // Hermes group itself: its id changes when it becomes a supergroup.
  bot.on('my_chat_member', (ctx) => {
    const chat = ctx.myChatMember.chat;
    if (chat.type !== 'private' && !inGroup(chat.id)) {
      logger.info(`Tala is in ${chat.id} (${'title' in chat ? chat.title : ''}), not the Hermes group: Tala stays quiet there but for buys`);
    }
  });

  // The Hermes group became a supergroup, with a new id. Tala follows it until a restart, and says what to set.
  bot.on('message:migrate_from_chat_id', async (ctx) => {
    if (options.groupId === null || ctx.msg.migrate_from_chat_id !== options.groupId) return;
    migratedTo = ctx.chat.id;
    logger.warn(`Tala: the Hermes group is now ${ctx.chat.id}. Set TELEGRAM_GROUP_ID to it.`);
    await quietly(ctx.reply(`Admins: this group is now a supergroup, with the id ${ctx.chat.id}. Set TELEGRAM_GROUP_ID to it on Render.`));
  });

  // ---------- Private chats ----------

  // Alerts by Telegram: Hermes's Settings open Tala with a link token (/start <token>), which ties this chat to
  // the routes that device watches and holds. /stop ends it, /alerts lists it. Anything else gets the help.
  const noPreview = { link_preview_options: { is_disabled: true } };
  bot.chatType('private').on('message', async (ctx) => {
    const text = ctx.msg.text?.trim() ?? '';
    try {
      const start = /^\/start(?:@\w+)?\s+([A-Za-z0-9_-]{24,64})$/.exec(text);
      if (start) {
        const linked = await linkTelegramChat(start[1], ctx.chat.id);
        await ctx.reply(
          linked ? alertsText(linked, 'Alerts are on.') : 'That link has expired. In Hermes, open Settings and link Telegram again.',
          noPreview
        );
        return;
      }
      // Anyone reads their own chat id here, for ADMIN_TELEGRAM_CHAT_IDS (the admin alerts)
      if (/^\/chatid(?:@\w+)?$/i.test(text)) {
        await ctx.reply(`Your chat id is ${ctx.chat.id}. To get Hermes admin alerts here, add it to ADMIN_TELEGRAM_CHAT_IDS on Render.`);
        return;
      }
      if (/^\/stop(?:@\w+)?$/i.test(text)) {
        const stopped = await unlinkTelegramChat(ctx.chat.id);
        await ctx.reply(stopped ? 'Alerts are off. Hermes will send nothing more here. Link again from Settings in Hermes.' : 'No Hermes alerts come to this chat.');
        return;
      }
      if (/^\/alerts(?:@\w+)?$/i.test(text)) {
        const watching = await telegramWatching(ctx.chat.id);
        await ctx.reply(
          watching ? alertsText(watching, 'Alerts come here for:') : 'No Hermes alerts come to this chat. In Hermes, open Settings and link Telegram.',
          noPreview
        );
        return;
      }
    } catch (error) {
      logger.warn(`Tala alerts: ${error instanceof Error ? error.message : error}`);
      await quietly(ctx.reply('Hermes alerts are unavailable right now. Try again shortly.'));
      return;
    }
    const asked = /^\/([a-z]+)(?:@\w+)?$/i.exec(text)?.[1]?.toLowerCase();
    const said = asked && Object.prototype.hasOwnProperty.call(LINK_COMMANDS, asked) ? linkText(LINK_COMMANDS[asked], mintNow()) : null;
    if (said) {
      await ctx.reply(said, noPreview);
      return;
    }
    await ctx.reply(`${helpText(answering())}\n\nAlerts in this chat: in Hermes, open Settings and link Telegram.\n\nThe Hermes group: ${groupLink()}`, noPreview);
  });

  // ---------- The group ----------

  // Every message and edit goes through moderation first. Spammers often post clean, then edit a link in.
  bot.on(['message', 'edited_message'], async (ctx, next) => {
    const message = ctx.msg;
    const chatId = message.chat.id;
    // Other chats only reach /groupid, which an admin uses to set Tala up
    if (!inGroup(chatId)) return next();
    // A join notice: check each new member who isn't muted (a member who left while muted), then remove the notice,
    // as with leave notices, which clutter the chat
    if (message.new_chat_members) {
      for (const member of message.new_chat_members) {
        const status = member.is_bot ? null : await ctx.api.getChatMember(chatId, member.id).catch(() => null);
        if (!status || !mutedUntilLater(status)) await checkNewcomer(ctx, chatId, member, message.from);
      }
    }
    if (message.new_chat_members || message.left_chat_member) return quietly(ctx.api.deleteMessage(chatId, message.message_id));
    // The group's linked channel relays its posts, and anonymous admins post as the group
    if (message.is_automatic_forward || message.sender_chat?.id === chatId) return next();
    const user = message.from;
    if (!user || (await isAdmin(ctx, chatId, user))) return next();
    // A bot still in the group was added by an admin (any other is banned on arrival), so it is trusted like one.
    // A buy bot's posts carry links and would otherwise read as a newcomer's, struck and in the end banned.
    if (user.is_bot) return next();

    if (message.sender_chat) {
      await quietly(ctx.api.deleteMessage(chatId, message.message_id));
      return quietly(ctx.api.banChatSenderChat(chatId, message.sender_chat.id));
    }
    if (await impostor(ctx, chatId, user)) {
      await quietly(ctx.api.deleteMessage(chatId, message.message_id));
      return ban(ctx, chatId, user, 'a name made to look like Hermes staff');
    }
    if (strikes.flooding(user.id)) {
      await quietly(ctx.api.deleteMessage(chatId, message.message_id));
      await mute(ctx, chatId, user, 10 * 60_000, 'flooding');
      return warn(ctx, chatId, `${name(user)} is muted for 10 minutes for flooding.`);
    }

    if (hasClaimLink(message.text ?? message.caption ?? '', linksIn(message))) {
      await quietly(ctx.api.deleteMessage(chatId, message.message_id));
      logger.info(`Tala removed a claim link from ${user.id}`);
      return warn(
        ctx,
        chatId,
        `I removed a claim link from ${name(user)}: anyone who opens one can claim it. Send it only to the person it's for, in a private message. If it was meant for no one here, take it back from Portfolio.`
      );
    }
    const finding = inspect({
      text: message.text ?? message.caption ?? '',
      urls: linksIn(message),
      forwarded: !!message.forward_origin,
      newcomer: Date.now() - (verifiedAt.get(user.id) ?? 0) < NEWCOMER_MS,
    });
    if (!finding) return next();

    await quietly(ctx.api.deleteMessage(chatId, message.message_id));
    const newcomer = Date.now() - (verifiedAt.get(user.id) ?? 0) < NEWCOMER_MS;
    const penalty = finding.scam && newcomer ? 'ban' : strikes.add(user.id);
    logger.info(`Tala removed a message from ${user.id} (${name(user)}): ${finding.reason}`);
    if (penalty === 'ban') return ban(ctx, chatId, user, finding.reason);
    if (penalty === 'mute') {
      await mute(ctx, chatId, user, 24 * 60 * 60_000, finding.reason);
      return warn(ctx, chatId, `I removed a message from ${name(user)}: ${finding.reason}. Muted for a day. Next time is a ban.`);
    }
    return warn(ctx, chatId, `I removed a message from ${name(user)}: ${finding.reason}. Next time is a day's mute.`);
  });

  // An admin checks Tala's setup here: each line says what is wrong and what to change
  bot.command('status', async (ctx) => {
    if (ctx.chat.type === 'private' || !ctx.from || !(await isAdmin(ctx, ctx.chat.id, ctx.from))) return;
    const here = ctx.chat.id;
    // The buys' own group: only the buys line belongs here
    if (!inGroup(here) && buys?.current()?.chatId === here) {
      await ctx.reply(['Tala status (the buys group)', buysStatus(buys)].join('\n'), { link_preview_options: { is_disabled: true } });
      return;
    }
    const lines = ['Tala status'];
    lines.push(
      ctx.chat.type === 'supergroup'
        ? 'Group: supergroup, ok'
        : 'Group: basic group. The welcome check needs a supergroup: set Chat history for new members to Visible.'
    );
    lines.push(
      options.groupId === null || Number.isNaN(options.groupId)
        ? groupIdProblem(here)
        : inGroup(here)
          ? 'TELEGRAM_GROUP_ID: this group, ok'
          : `TELEGRAM_GROUP_ID: ${options.groupId}, not this group. Set it to ${here} on Render.`
    );
    const me = await ctx.api.getChatMember(here, ctx.me.id).catch(() => null);
    if (me?.status === 'administrator') {
      const missing = [!me.can_delete_messages && 'Delete messages', !me.can_restrict_members && 'Ban users'].filter(Boolean);
      lines.push(missing.length ? `Admin rights: missing ${missing.join(' and ')}. Turn them on.` : 'Admin rights: ok');
    } else {
      lines.push('Admin: no. Make me an admin with Delete messages and Ban users.');
    }
    const hook = await ctx.api.getWebhookInfo().catch(() => null);
    if (hook) {
      lines.push(hook.allowed_updates?.includes('chat_member') ? 'Join updates: on' : 'Join updates: off. Restart the API on Render.');
      if (hook.last_error_message) lines.push(`Last delivery error: ${hook.last_error_message}`);
    }
    if (inGroup(here)) {
      // Read the public link again, so a username set a moment ago counts at once
      const full = await ctx.api.getChat(here).catch(() => null);
      if (full) setGroupUsername(full.username);
      lines.push(
        full?.username
          ? `Public link: t.me/${full.username}. Members may post it.`
          : 'Public link: none. The group joins by invite.'
      );
    }
    lines.push(answersEnabled() ? 'Answers: on' : 'Answers: off until ANTHROPIC_API_KEY is set');
    lines.push(`Keyword replies: ${filters.list().length} set by admins (/filters), plus /links and the link requests`);
    if (buys) lines.push(buysStatus(buys));
    const renames = oldSettings();
    if (renames.length) lines.push(`Rename on Render: ${renames.join(', ')}. The old names still work.`);
    await ctx.reply(lines.join('\n'));
  });

  // An admin finds the group's id here, for TELEGRAM_GROUP_ID
  bot.command('groupid', async (ctx) => {
    if (ctx.chat.type === 'private' || !ctx.from || !(await isAdmin(ctx, ctx.chat.id, ctx.from))) return;
    await ctx.reply(`This group's id is ${ctx.chat.id}. Set TELEGRAM_GROUP_ID to it on Render.`);
  });

  // Who may set up buys here: an admin of the Hermes group, in its topics; in a group of the buys' own, someone who
  // is an admin there and, by their own account (not anonymously), of the Hermes group. Anyone can add a bot to a
  // group of theirs, so admin rights there alone never move the feed.
  async function mayRunBuys(ctx: Context, chatId: number, user: User): Promise<boolean> {
    if (inGroup(chatId)) return isAdmin(ctx, chatId, user);
    const hermes = migratedTo ?? options.groupId;
    if (hermes === null || Number.isNaN(hermes) || user.id === ANONYMOUS_ADMIN || user.id === TELEGRAM_SERVICE) return false;
    try {
      return (await adminsOf(ctx, hermes)).ids.has(user.id) && (await isAdmin(ctx, chatId, user));
    } catch {
      return false;
    }
  }

  // An admin sets up the token's buys in the topic (or group) they should post in: /buys [mint], /buys off
  bot.command('buys', async (ctx) => {
    if (ctx.chat.type === 'private' || ctx.chat.type === 'channel' || !ctx.from || !(await mayRunBuys(ctx, ctx.chat.id, ctx.from))) return;
    const say = async (text: string) => {
      try {
        await ctx.reply(text, { link_preview_options: { is_disabled: true } });
      } catch (error) {
        // Tala can't post in the topic (a closed topic, or rights): say so in General. The setup stays, so buys
        // start there once Tala can.
        const why = (error as { description?: string }).description ?? (error instanceof Error ? error.message : String(error));
        await quietly(
          ctx.api.sendMessage(
            ctx.chat.id,
            `Admins: I can't post in that topic (${why.replace(/^Bad Request:\s*/i, '')}). Give me the Manage topics right, or reopen the topic, and buys start there.`
          )
        );
      }
    };
    if (!buys) return say('Buys are off on this server.');
    const words = ctx.match.trim().split(/\s+/).filter(Boolean);
    const current = buys.current();
    if (words[0]?.toLowerCase() === 'off') {
      await buys.configure(null);
      return say('Buys are off. Send /buys in a topic to start them again.');
    }
    // /buys min was a smallest buy in USD; every buy posts now (the owner's call, 9 Dec 2026)
    if (words[0]?.toLowerCase() === 'min') return say('Every buy posts, however small. To stop them, send /buys off.');
    const mint = words[0] ? validMint(words[0]) : current?.mint ?? defaultMint();
    if (!mint) {
      return say(
        words[0]
          ? 'That is not a Solana address. Send /buys followed by the token\'s mint address.'
          : 'Send /buys followed by the token\'s mint address, in the topic where buys should post.'
      );
    }
    const threadId = ctx.msg.is_topic_message ? ctx.msg.message_thread_id ?? null : null;
    const saved = await buys.configure({ chatId: ctx.chat.id, threadId, mint });
    const token = await jupiterQuote(mint).catch(() => null);
    const label = token?.symbol ? `$${token.symbol.replace(/\s+/g, '')}` : shortAddress(mint);
    await say(
      [
        `Every buy of ${label} posts ${threadId ? 'in this topic' : 'here'}.`,
        `Mint: ${mint}`,
        token?.usdPrice ? '' : 'Jupiter has no price for it yet, so buys post without one until it does.',
        'Stop them with /buys off.',
        saved ? '' : 'The database is off, so a restart forgets this: send /buys again after one.',
      ]
        .filter(Boolean)
        .join('\n')
    );
  });

  // Links on request: /links, /app, /docs, /api (/sdk), /routes, /x (/twitter), /ca
  bot.command(Object.keys(LINK_COMMANDS), async (ctx) => {
    if (!inGroup(ctx.chat.id)) return;
    const said = linkText(LINK_COMMANDS[ctx.message!.text.slice(1).split(/[@\s]/)[0].toLowerCase()], mintNow());
    if (said) await ctx.reply(said, { link_preview_options: { is_disabled: true }, reply_parameters: { message_id: ctx.msg.message_id } });
  });

  // An admin's own keyword replies, Rose style: /filter <word> <reply>, or /filter <word> as a reply to a message
  // whose text becomes the reply. A phrase goes in quotes: /filter "buy hermes" <reply>.
  bot.command('filter', async (ctx) => {
    if (!inGroup(ctx.chat.id) || !ctx.from || !(await isAdmin(ctx, ctx.chat.id, ctx.from))) return;
    const args = ctx.match.trim();
    const quoted = /^["“]([^"”]+)["”]\s*([\s\S]*)$/.exec(args);
    const [word, rest] = quoted ? [quoted[1], quoted[2]] : [args.split(/\s+/)[0] ?? '', args.slice((args.split(/\s+/)[0] ?? '').length)];
    const replyText = rest.trim() || ctx.msg.reply_to_message?.text || ctx.msg.reply_to_message?.caption || '';
    if (!word) {
      await ctx.reply('Send /filter followed by the keyword and the reply, for example: /filter roadmap The roadmap is on the landing page: hermesagg.xyz', { link_preview_options: { is_disabled: true } });
      return;
    }
    const result = await filters.set(word, replyText);
    if (!result.ok) {
      await ctx.reply(result.why);
      return;
    }
    await ctx.reply(
      [
        `${result.replaced ? 'Updated' : 'Added'}: when a member writes "${word.replace(/^["“]|["”]$/g, '').trim().toLowerCase()}", I reply with your text.`,
        result.saved ? '' : 'The database is off, so a restart forgets this.',
      ].filter(Boolean).join('\n')
    );
  });

  bot.command('filters', async (ctx) => {
    if (!inGroup(ctx.chat.id) || !ctx.from || !(await isAdmin(ctx, ctx.chat.id, ctx.from))) return;
    const list = filters.list();
    await ctx.reply(
      list.length
        ? `Keyword replies (${list.length}):\n${list.map((word) => `- ${word}`).join('\n')}\n\nRemove one with /unfilter <word>.`
        : 'No keyword replies yet. Add one with /filter <word> <reply>.'
    );
  });

  bot.command('unfilter', async (ctx) => {
    if (!inGroup(ctx.chat.id) || !ctx.from || !(await isAdmin(ctx, ctx.chat.id, ctx.from))) return;
    const word = ctx.match.trim();
    if (!word) {
      await ctx.reply('Send /unfilter followed by the keyword. /filters lists them.');
      return;
    }
    await ctx.reply((await filters.remove(word)) ? `Removed the reply for "${word.toLowerCase()}".` : `No reply is set for "${word.toLowerCase()}". /filters lists them.`);
  });

  bot.command('rules', (ctx) => (inGroup(ctx.chat.id) ? ctx.reply(RULES_TEXT) : undefined));
  bot.command(['help', 'start'], (ctx) =>
    inGroup(ctx.chat.id) ? ctx.reply(helpText(answering()), { link_preview_options: { is_disabled: true } }) : undefined
  );

  bot.command('ask', async (ctx) => {
    if (!inGroup(ctx.chat.id) || !ctx.from) return;
    const text = ctx.match.trim();
    if (!text) {
      await ctx.reply('Ask after the command, for example: /ask How does the Safety Score work?');
      return;
    }
    reply(ctx, ctx.msg, ctx.from, text, true);
  });

  // Questions: a mention (the handle, or "Tala, ..." at the start), a reply to Tala, or unasked a member's question
  // about Hermes
  const CALLED = /^\s*tala\b[\s,:!.-]*/i;
  bot.on('message:text', async (ctx) => {
    if (!inGroup(ctx.chat.id) || !ctx.from || ctx.msg.text.startsWith('/')) return;
    const text = ctx.msg.text;
    const mention = `@${ctx.me.username}`.toLowerCase();
    const mentioned = text.toLowerCase().includes(mention) || CALLED.test(text);
    const repliedToTala = ctx.msg.reply_to_message?.from?.id === ctx.me.id;
    const admin = await isAdmin(ctx, ctx.chat.id, ctx.from);
    // A keyword an admin set, then a request for a link. Admins' own posts never set one off (an announcement with
    // its links would). One reply per keyword a minute in each topic.
    if (!admin && !ctx.from.is_bot) {
      const bare = text.replace(new RegExp(mention, 'ig'), '').replace(CALLED, '').trim();
      const custom = filters.match(bare);
      const key = custom ? null : linkRequest(bare);
      const said = custom ? custom.reply : key ? linkText(key, mintNow()) : null;
      if (said) {
        const where = `${ctx.chat.id}:${ctx.msg.message_thread_id ?? 0}:${custom ? `f:${custom.keyword}` : key}`;
        if (cooldown.take(where)) {
          await quietly(ctx.reply(said, { link_preview_options: { is_disabled: true }, reply_parameters: { message_id: ctx.msg.message_id } }));
        }
        return;
      }
    }
    if (mentioned || repliedToTala) {
      return reply(ctx, ctx.msg, ctx.from, text.replace(new RegExp(mention, 'ig'), '').replace(CALLED, '').trim() || text, true);
    }
    // Without a tag: any member's question or call for help. Members replying to or tagging each other, admins,
    // bots and forwards are left alone. Claude stays quiet when a question isn't for Tala.
    if (!autoAnswer || admin || ctx.from.is_bot || ctx.msg.forward_origin || realReply(ctx.msg) || tagsSomeoneElse(ctx.msg, mention)) return;
    if (QUESTION.test(text) && text.replace(/[^\p{L}\p{N}]/gu, '').length >= 4) reply(ctx, ctx.msg, ctx.from, text, false);
  });

  // Runs after the webhook has answered Telegram: an answer can take a few seconds
  function reply(ctx: Context, message: Message, from: User, text: string, asked: boolean) {
    void (async () => {
      if (!answersEnabled() && !options.ask) {
        if (asked) await quietly(ctx.reply('I can\'t answer questions yet. The Docs have the answers: hermesagg.xyz/docs'));
        return;
      }
      if (!mayAnswer(from.id)) return;
      // In a group with topics, answer in the topic the question was asked in
      const topic = message.is_topic_message ? { message_thread_id: message.message_thread_id } : {};
      // Typing shows only when Tala was called: an untagged question may get no answer
      if (asked) await quietly(ctx.api.sendChatAction(message.chat.id, 'typing', topic));
      const replyingTo = realReply(message) ? message.reply_to_message?.text ?? message.reply_to_message?.caption : undefined;
      const said = await ask({ name: from.first_name, text, replyingTo, addressed: asked });
      if (!said) {
        if (asked) await quietly(ctx.reply('I don\'t have a good answer for that. The Docs may: hermesagg.xyz/docs', { reply_parameters: { message_id: message.message_id } }));
        return;
      }
      await quietly(
        ctx.api.sendMessage(message.chat.id, said, {
          ...topic,
          reply_parameters: { message_id: message.message_id },
          link_preview_options: { is_disabled: true },
        })
      );
    })();
  }

  bot.catch((error) => logger.warn(`Tala: ${error.error instanceof Error ? error.error.message : error.error}`));
  return bot;
}

// The buys line in /status
function buysStatus(buys: BuyFeed): string {
  const setup = buys.current();
  if (!setup) return 'Buys: off. In the buys topic, send /buys with the token\'s mint address.';
  const last = buys.lastPostAt ? `${new Date(buys.lastPostAt).toISOString().slice(0, 16).replace('T', ' ')} UTC` : 'none yet';
  return [
    `Buys: every buy of ${shortAddress(setup.mint)}${setup.threadId ? ` in topic ${setup.threadId}` : ''}, last post ${last}`,
    buys.postError ? `Buys: the last post failed: ${buys.postError}` : '',
    buys.readError ? `Buys: the last read of the chain failed: ${buys.readError}` : '',
    tradeStreamLine(buys),
  ]
    .filter(Boolean)
    .join('\n');
}

// CoinGecko's trade stream, when the plan has it: Tala reads each trade it names at once, the 15-second read still runs
function tradeStreamLine(buys: BuyFeed): string {
  const trades = buys.tradeStatus();
  if (!trades || trades.state === 'off') return '';
  const credits = `${trades.creditsToday} of ${trades.dailyCredits} credits today`;
  const state: Record<string, string> = {
    open: `open, ${trades.firstHeard} trades heard first since the API started`,
    idle: 'waiting for a pool to watch',
    connecting: 'connecting',
    retrying: `reconnecting${trades.lastError ? ` (${trades.lastError})` : ''}`,
    refused: `refused by CoinGecko${trades.lastError ? ` (${trades.lastError})` : ''}, trying again in 10 minutes`,
    budget: 'paused until tomorrow (UTC) at its daily cap',
  };
  return `Buys: CoinGecko's trade stream ${state[trades.state] ?? trades.state}, ${credits}`;
}

// Every link in a message: typed links, hidden text links, and the same in captions
function linksIn(message: Message): string[] {
  const text = message.text ?? message.caption ?? '';
  const entities = message.entities ?? message.caption_entities ?? [];
  const links: string[] = [];
  for (const entity of entities) {
    if (entity.type === 'url') links.push(text.slice(entity.offset, entity.offset + entity.length));
    if (entity.type === 'text_link') links.push(entity.url);
  }
  return links;
}

// ---------- Wiring to Telegram ----------

const buyFeed = TOKEN && GROUP_ID !== null && !Number.isNaN(GROUP_ID) ? new BuyFeed() : null;
const filterStore = new Filters();
const bot = TOKEN ? createTalaBot({ token: TOKEN, groupId: GROUP_ID, buyFeed, filters: filterStore }) : null;
// Telegram sends this with every update, so only Telegram can call the webhook
const secretToken = TOKEN ? createHash('sha256').update(TOKEN).digest('hex') : '';

function fromTelegram(given: string | undefined): boolean {
  const a = Buffer.from(given ?? '');
  const b = Buffer.from(secretToken);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * The webhook route. The secret is checked before anything else, and no error can escape: Express 4 doesn't catch
 * a failed async handler, and an unhandled rejection would stop the whole API. A slow update (an answer waiting on
 * Claude) returns to Telegram after 9 seconds and finishes on its own.
 */
export function talaWebhook(): { path: string; handler: RequestHandler } | null {
  if (!bot) return null;
  const handle = webhookCallback(bot, 'express', { secretToken, onTimeout: 'return', timeoutMilliseconds: 9_000 });
  const handler: RequestHandler = (req, res) => {
    if (!fromTelegram(req.header('X-Telegram-Bot-Api-Secret-Token'))) {
      res.sendStatus(401);
      return;
    }
    handle(req, res).catch((error: unknown) => {
      logger.warn(`Tala webhook: ${error instanceof Error ? error.message : error}`);
      // Telegram sends the update again later
      if (!res.headersSent) res.sendStatus(500);
    });
  };
  return { path: WEBHOOK_PATH, handler };
}

const GROUP_LINK_EVERY_MS = 10 * 60_000;

// The Hermes group's public username, so members may post t.me/<username>. A failed read keeps the last one.
async function readGroupLink(): Promise<void> {
  if (!bot || GROUP_ID === null || Number.isNaN(GROUP_ID)) return;
  try {
    const chat = await bot.api.getChat(GROUP_ID);
    setGroupUsername(chat.username);
  } catch (error) {
    logger.debug(`Tala could not read the group's link: ${error instanceof Error ? error.message : error}`);
  }
}

const GROUP_MENU = [
  { command: 'links', description: 'Every Hermes link' },
  { command: 'app', description: 'The Hermes app' },
  { command: 'docs', description: 'Hermes Docs' },
  { command: 'api', description: 'The Hermes API' },
  { command: 'routes', description: 'Live rates and Safety Scores' },
  { command: 'x', description: 'Hermes on X' },
  { command: 'rules', description: 'The group rules' },
  { command: 'help', description: 'What Tala does' },
];
const PRIVATE_MENU = [
  { command: 'alerts', description: 'The routes your alerts follow' },
  { command: 'stop', description: 'Turn your alerts off' },
  { command: 'links', description: 'Every Hermes link' },
  { command: 'help', description: 'What Tala does' },
];

// A failed menu only means members type the commands themselves
async function setMenus(target: Bot): Promise<void> {
  try {
    await target.api.setMyCommands(PRIVATE_MENU, { scope: { type: 'all_private_chats' } });
    if (GROUP_ID !== null && !Number.isNaN(GROUP_ID)) await target.api.setMyCommands(GROUP_MENU, { scope: { type: 'chat', chat_id: GROUP_ID } });
  } catch (error) {
    logger.debug(`Tala could not set its command menu: ${error instanceof Error ? error.message : error}`);
  }
}

/**
 * Point Telegram at this server's webhook. Render gives the service its public address in RENDER_EXTERNAL_URL.
 */
export async function startTala(): Promise<void> {
  if (!bot) return;
  const base = process.env.TELEGRAM_WEBHOOK_BASE || process.env.RENDER_EXTERNAL_URL;
  if (!base) {
    logger.warn('Tala is off: no public address for the webhook (RENDER_EXTERNAL_URL or TELEGRAM_WEBHOOK_BASE)');
    return;
  }
  try {
    await bot.init();
    // Alert links name this bot, whatever its handle
    setBotUsername(bot.botInfo.username);
    await bot.api.setWebhook(`${base.replace(/\/$/, '')}${WEBHOOK_PATH}`, {
      secret_token: secretToken,
      allowed_updates: ['message', 'edited_message', 'callback_query', 'chat_member', 'my_chat_member'],
    });
    // The buys an admin set up before the restart
    await buyFeed?.load();
    // The keyword replies admins set before the restart
    await filterStore.load();
    // The menu members see when they type "/": the link commands in the group, alerts in private
    await setMenus(bot);
    // The group's public link, if it has one, read now and every 10 minutes
    await readGroupLink();
    setInterval(() => void readGroupLink(), GROUP_LINK_EVERY_MS).unref();
    const renames = oldSettings();
    if (renames.length) logger.warn(`Tala: rename on Render (the old names still work): ${renames.join(', ')}`);
    logger.info(
      `Tala is on as @${bot.botInfo.username}${GROUP_ID === null ? ': set TELEGRAM_GROUP_ID (send /groupid in the group)' : ` in ${GROUP_ID}`}${answersEnabled() ? '' : ', answers off (no ANTHROPIC_API_KEY)'}`
    );
  } catch (error) {
    logger.warn(`Tala could not start: ${error instanceof Error ? error.message : error}`);
  }
}
