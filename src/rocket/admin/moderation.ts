import { ClientError } from '../../domain/errors'
import type { Decision, ModerationApi, ReportFilter, ReportGroup, ReportLine, ReportType } from '../../domain/admin/moderation'
import { number, object, required, string, time } from '../json'
import type { Transport } from '../transport'
import { pageSize, page } from './common'

export class Moderation implements ModerationApi {
  constructor(private readonly api: Transport, private readonly ownerId: string) {}

  async list(filter: ReportFilter, offset: number) {
    const byMessage = filter.type === 'posts'
    const result = await this.api.get(byMessage ? 'moderation.reportsByUsers' : 'moderation.userReports', {
      selector: filter.query.trim(), offset, count: pageSize, oldest: filter.oldest, latest: filter.latest,
    })
    return page(result, 'reports', row => {
      const account = byMessage ? row : object(row.reportedUser)
      return {
        userId: required(byMessage ? row.userId : account._id),
        name: string(account.name), username: string(account.username), time: time(row.ts), count: number(row.count),
      }
    })
  }

  async details(group: ReportGroup, type: ReportType, offset: number, messageId?: string) {
    const posts = !messageId && type === 'posts'
    const endpoint = messageId ? 'moderation.reports' : posts ? 'moderation.user.reportedMessages' : 'moderation.user.reportsByUserId'
    const data = await this.api.get(endpoint, {
      offset, count: pageSize, ...(messageId ? { msgId: messageId } : { userId: group.userId }),
    })
    if (data.user && object(data.user)._id !== group.userId) throw new ClientError('invalid')
    const result = page<ReportLine>(data, posts ? 'messages' : 'reports', row => {
      const author = object(row.reportedBy)
      const message = object(row.message)
      const room = object(row.room)
      const encrypted = message.t === 'e2e' || message.e2e === 'pending' || message.e2e === 'done'
      return {
        id: required(row._id), messageId: posts ? required(message._id) : undefined,
        author: string(author.name) || string(author.username), room: string(room.fname) || string(room.name),
        encrypted, text: encrypted ? '' : string(posts ? message.msg : row.description), time: time(row.ts),
      }
    })
    // Some releases group duplicate complaints after the page boundary.
    if (posts && number(data.count) !== result.items.length) result.scanned = number(data.count)
    return result
  }

  async act(group: ReportGroup, action: Decision, reason: string, messageId?: string) {
    const userId = group.userId
    if (!userId || userId === this.ownerId || action === 'dismissPost' && !messageId) throw new ClientError('denied')
    if (action === 'deactivate') {
      await this.api.post('users.setActiveStatus', { userId, activeStatus: false })
      return
    }
    const route = action === 'removePosts' ? 'moderation.user.deleteReportedMessages'
      : action === 'dismissProfile' ? 'moderation.dismissUserReports' : 'moderation.dismissReports'
    await this.api.post(route, {
      ...(action === 'dismissPost' ? { msgId: messageId } : { userId }), reason: reason.trim() || undefined,
    })
  }
}
