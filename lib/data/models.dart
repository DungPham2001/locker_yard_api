import 'package:flutter/material.dart';
import '../core/theme.dart';

enum UStatus { vacant, rented, held, grace, locked, maint, retired }

extension UStatusX on UStatus {
  String get label => const {
        UStatus.vacant: 'Trống',
        UStatus.rented: 'Đã thuê',
        UStatus.held: 'Giữ chỗ',
        UStatus.grace: 'Ân hạn',
        UStatus.locked: 'Khóa giữ',
        UStatus.maint: 'Bảo trì',
        UStatus.retired: 'Ngừng thuê',
      }[this]!;

  Color get color => const {
        UStatus.vacant: Pal.mint,
        UStatus.rented: Pal.orange,
        UStatus.held: Pal.amber,
        UStatus.grace: Pal.red,
        UStatus.locked: Pal.violet,
        UStatus.maint: Pal.steel,
        UStatus.retired: Color(0xFFB9BDC4),
      }[this]!;
}

class UnitSize {
  final String id, name;
  final int wCm, lCm, hCm;
  final int priceMonth;
  const UnitSize(this.id, this.name, this.wCm, this.lCm, this.hCm, this.priceMonth);
  double get m2 => wCm * lCm / 10000;
  double get m3 => wCm * lCm * hCm / 1000000;
}

class Unit {
  final String id, code, zone; // zone = row letter A/B/C
  final String sizeId;
  final int col; // column start inside the row
  final int span; // merged cells
  final int mult; // how many base units were merged into this one
  final String kind;
  UStatus status;
  String? contractId;
  List<String> tags;
  String note;
  Unit({
    required this.id,
    required this.code,
    required this.zone,
    required this.sizeId,
    required this.col,
    this.span = 1,
    this.mult = 1,
    this.kind = 'Ngăn kín',
    this.status = UStatus.vacant,
    this.contractId,
    this.tags = const [],
    this.note = '',
  });
}

class Tenant {
  final String id;
  String name, phone, email, kind, note;
  List<String> tags;
  String? group;
  Tenant(this.id, this.name, this.phone,
      {this.email = '', this.kind = 'Cá nhân', this.note = '', this.tags = const [], this.group});
}

enum CStatus { draft, active, grace, ended }

extension CStatusX on CStatus {
  String get label => const {
        CStatus.draft: 'Nháp',
        CStatus.active: 'Hiệu lực',
        CStatus.grace: 'Ân hạn',
        CStatus.ended: 'Đã kết thúc',
      }[this]!;
  Color get color => const {
        CStatus.draft: Pal.steel,
        CStatus.active: Pal.mint,
        CStatus.grace: Pal.red,
        CStatus.ended: Color(0xFF9AA0A9),
      }[this]!;
}

class Contract {
  final String id, tenantId;
  String unitId;
  DateTime start, end;
  String cycle; // Tuần / Tháng / Quý
  int price, deposit;
  CStatus status;
  List<String> history;
  Contract({
    required this.id,
    required this.tenantId,
    required this.unitId,
    required this.start,
    required this.end,
    required this.cycle,
    required this.price,
    required this.deposit,
    this.status = CStatus.active,
    List<String>? history,
  }) : history = history ?? [];
  int daysLeft(DateTime now) => DateTime(end.year, end.month, end.day)
      .difference(DateTime(now.year, now.month, now.day))
      .inDays;
}

enum AlertGroup { due, today, soon, done }

class AlertItem {
  final String id, kind, title, sub;
  final IconData icon;
  final Color color;
  AlertGroup group;
  final String? refUnit, refContract;
  int snoozed;
  AlertItem(this.id, this.kind, this.title, this.sub, this.icon, this.color, this.group,
      {this.refUnit, this.refContract, this.snoozed = 0});
}

class Lead {
  final String id;
  String name, phone, need, source;
  String callback;
  Lead(this.id, this.name, this.phone, this.need, this.source, this.callback);
}

class Staff {
  final String id;
  String name, role, phone, shift;
  Staff(this.id, this.name, this.role, this.phone, this.shift);
}

class Product {
  final String id;
  String name, unit;
  int price, stock, minStock;
  Product(this.id, this.name, this.unit, this.price, this.stock, this.minStock);
}

class Expense {
  final String id;
  String title, cat;
  int amount;
  DateTime at;
  Expense(this.id, this.title, this.cat, this.amount, this.at);
}

class Incident {
  final String id;
  String kind, text, unitCode;
  DateTime at;
  bool resolved;
  Incident(this.id, this.kind, this.text, this.unitCode, this.at, this.resolved);
}

class AccessEntry {
  final String id, unitCode, who;
  final DateTime inAt;
  DateTime? outAt;
  bool afterHours;
  AccessEntry(this.id, this.unitCode, this.who, this.inAt, this.outAt, {this.afterHours = false});
}

enum Period { today, d7, d14, m1, m3, m6, y1, all, custom }

extension PeriodX on Period {
  String get label => const {
        Period.today: 'Hôm nay',
        Period.d7: '7 ngày',
        Period.d14: '14 ngày',
        Period.m1: '1 tháng',
        Period.m3: '3 tháng',
        Period.m6: '6 tháng',
        Period.y1: '1 năm',
        Period.all: 'Tất cả',
        Period.custom: 'Tùy chọn',
      }[this]!;
}
