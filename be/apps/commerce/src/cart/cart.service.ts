import type { AuthUser } from '@app/common';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import {
  ArtworkSummary,
  SellerSummary,
} from '../catalog/catalog-projection.entities';
import { purchaseProblem } from '../catalog/purchasable';
import { Cart, CartItem } from './cart.entities';

export interface SellerRef {
  id: string;
  displayName: string;
  slug: string | null;
}

export interface CartLine {
  artworkId: string;
  title: string;
  coverImageUrl: string | null;
  unitPrice: number | null;
  quantity: number;
  /** Số bản còn mua được (projection). */
  available: number;
  lineTotal: number;
  /** Lý do không mua được (null = ổn). Dòng có lỗi không được tính vào tạm tính. */
  problem: string | null;
}

export interface CartGroup {
  seller: SellerRef;
  items: CartLine[];
  subtotal: number;
}

export interface CartResponse {
  groups: CartGroup[];
  itemCount: number;
  subtotal: number;
  hasProblems: boolean;
}

export const UNKNOWN_SELLER = 'Nghệ sĩ Artium';

@Injectable()
export class CartService {
  constructor(private readonly dataSource: DataSource) {}

  private async cartOf(m: EntityManager, userId: string): Promise<Cart> {
    await m.query(
      `INSERT INTO carts (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
      [userId],
    );
    return m.findOneOrFail(Cart, { where: { userId } });
  }

  async get(user: AuthUser): Promise<CartResponse> {
    const cart = await this.dataSource.getRepository(Cart).findOne({
      where: { userId: user.id },
    });
    if (!cart)
      return { groups: [], itemCount: 0, subtotal: 0, hasProblems: false };
    const items = await this.dataSource.getRepository(CartItem).find({
      where: { cartId: cart.id },
      order: { addedAt: 'ASC' },
    });
    return this.build(this.dataSource.manager, items, user.id);
  }

  /** Dựng giỏ (nhóm theo nghệ sĩ) từ các dòng — dùng chung cho xem trước đơn "Mua ngay". */
  async build(
    m: EntityManager,
    items: { artworkId: string; sellerId: string; quantity: number }[],
    buyerId: string,
  ): Promise<CartResponse> {
    if (!items.length)
      return { groups: [], itemCount: 0, subtotal: 0, hasProblems: false };
    const artworks = await m.find(ArtworkSummary, {
      where: { artworkId: In(items.map((i) => i.artworkId)) },
    });
    const sellers = await m.find(SellerSummary, {
      where: { sellerId: In([...new Set(items.map((i) => i.sellerId))]) },
    });
    const art = new Map(artworks.map((a) => [a.artworkId, a]));
    const sel = new Map(sellers.map((s) => [s.sellerId, s]));
    const groups = new Map<string, CartGroup>();
    for (const i of items) {
      const a = art.get(i.artworkId);
      const problem = purchaseProblem(a, i.quantity, buyerId);
      const unitPrice = a?.price ?? null;
      const line: CartLine = {
        artworkId: i.artworkId,
        title: a?.title ?? 'Tác phẩm không còn tồn tại',
        coverImageUrl: a?.coverImageUrl ?? null,
        unitPrice,
        quantity: i.quantity,
        available: Math.max(0, a?.quantityAvailable ?? 0),
        lineTotal: unitPrice !== null ? unitPrice * i.quantity : 0,
        problem,
      };
      let g = groups.get(i.sellerId);
      if (!g) {
        const s = sel.get(i.sellerId);
        g = {
          seller: {
            id: i.sellerId,
            displayName: s?.displayName ?? UNKNOWN_SELLER,
            slug: s?.slug ?? null,
          },
          items: [],
          subtotal: 0,
        };
        groups.set(i.sellerId, g);
      }
      g.items.push(line);
      if (!problem) g.subtotal += line.lineTotal;
    }
    const list = [...groups.values()];
    const lines = list.flatMap((g) => g.items);
    return {
      groups: list,
      itemCount: lines.reduce((n, l) => n + l.quantity, 0),
      subtotal: list.reduce((n, g) => n + g.subtotal, 0),
      hasProblems: lines.some((l) => l.problem !== null),
    };
  }

  async add(
    user: AuthUser,
    artworkId: string,
    quantity = 1,
  ): Promise<CartResponse> {
    await this.dataSource.transaction(async (m) => {
      const a = await m.findOne(ArtworkSummary, { where: { artworkId } });
      const cart = await this.cartOf(m, user.id);
      const existing = await m.findOne(CartItem, {
        where: { cartId: cart.id, artworkId },
        lock: { mode: 'pessimistic_write' },
      });
      const total = (existing?.quantity ?? 0) + quantity;
      const problem = purchaseProblem(a, total, user.id);
      if (problem) {
        throw new BadRequestException(
          existing && a && total > a.quantityAvailable
            ? `Giỏ hàng đã có ${existing.quantity} bản, chỉ còn ${a.quantityAvailable} bản`
            : problem,
        );
      }
      if (existing) {
        existing.quantity = total;
        await m.save(existing);
      } else {
        await m.insert(CartItem, {
          cartId: cart.id,
          artworkId,
          sellerId: a!.sellerId,
          quantity,
        });
      }
      await m.update(Cart, { id: cart.id }, { updatedAt: new Date() });
    });
    return this.get(user);
  }

  async setQuantity(
    user: AuthUser,
    artworkId: string,
    quantity: number,
  ): Promise<CartResponse> {
    await this.dataSource.transaction(async (m) => {
      const item = await this.findItem(m, user.id, artworkId);
      const a = await m.findOne(ArtworkSummary, { where: { artworkId } });
      if (a && quantity > a.quantityAvailable) {
        throw new BadRequestException(`Chỉ còn ${a.quantityAvailable} bản`);
      }
      item.quantity = quantity;
      await m.save(item);
    });
    return this.get(user);
  }

  async remove(user: AuthUser, artworkId: string): Promise<CartResponse> {
    await this.dataSource.transaction(async (m) => {
      const item = await this.findItem(m, user.id, artworkId);
      await m.delete(CartItem, { id: item.id });
    });
    return this.get(user);
  }

  async clear(user: AuthUser): Promise<void> {
    await this.dataSource.query(
      `DELETE FROM cart_items WHERE cart_id IN (SELECT id FROM carts WHERE user_id = $1)`,
      [user.id],
    );
  }

  /** Các dòng trong giỏ (dùng khi đặt hàng). */
  async lines(
    m: EntityManager,
    userId: string,
  ): Promise<{ artworkId: string; sellerId: string; quantity: number }[]> {
    return m
      .getRepository(CartItem)
      .createQueryBuilder('i')
      .innerJoin(Cart, 'c', 'c.id = i.cart_id')
      .where('c.user_id = :userId', { userId })
      .orderBy('i.added_at', 'ASC')
      .getMany();
  }

  /** Bỏ khỏi giỏ các tác phẩm vừa đặt (trong transaction tạo đơn). */
  async removeArtworks(
    m: EntityManager,
    userId: string,
    artworkIds: string[],
  ): Promise<void> {
    if (!artworkIds.length) return;
    await m.query(
      `DELETE FROM cart_items
        WHERE cart_id IN (SELECT id FROM carts WHERE user_id = $1) AND artwork_id = ANY($2)`,
      [userId, artworkIds],
    );
  }

  private async findItem(
    m: EntityManager,
    userId: string,
    artworkId: string,
  ): Promise<CartItem> {
    const item = await m
      .getRepository(CartItem)
      .createQueryBuilder('i')
      .innerJoin(Cart, 'c', 'c.id = i.cart_id')
      .where('c.user_id = :userId AND i.artwork_id = :artworkId', {
        userId,
        artworkId,
      })
      .setLock('pessimistic_write', undefined, ['i'])
      .getOne();
    if (!item) throw new NotFoundException('Tác phẩm không có trong giỏ hàng');
    return item;
  }
}
