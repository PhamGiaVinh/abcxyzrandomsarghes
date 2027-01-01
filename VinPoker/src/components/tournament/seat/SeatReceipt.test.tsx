import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SeatReceipt } from "./SeatReceipt";

describe("SeatReceipt", () => {
  it("aligns the Final Day QR modules with whole pixels in the existing frame", () => {
    const code = "FD-0123456789abcdef0123456789abcdef";
    const { container } = render(<SeatReceipt tournamentName="Final Day" playerName="TEST"
      tableNumber={1} seatNumber={1} receiptCode={code} qrValue={code} />);
    const qr = container.querySelector("svg");
    expect(qr).toHaveAttribute("width", "164");
    expect(qr).toHaveAttribute("height", "164");
    expect(qr).toHaveAttribute("viewBox", "0 0 41 41");
  });
  it("renders a confirmed buy-in receipt with real receipt and reference codes", () => {
    const { container } = render(
      <SeatReceipt
        tournamentName="Center Point Poker Club – P Evening Deepstack Turbo"
        playerName="Phạm Gia Vinh Nguyễn Văn Tên Rất Dài"
        tableNumber={12}
        seatNumber={9}
        receiptCode="SEAT-RECEIPT-QR"
        qrValue="SEAT-RECEIPT-QR"
        status="confirmed"
        clubName="Center Point Poker Club"
        clubAddress="123 Đường Mẫu, Quận 1"
        totalPay={2_300_000}
        completedAt="2026-08-15T13:24:00.000Z"
        completedAtSource="confirmed_at"
        confirmationCode="VINREG852B0VEG"
      />,
    );

    expect(screen.getByText("PHIẾU BUY-IN")).toBeInTheDocument();
    expect(screen.getByText("BUY-IN RECEIPT")).toBeInTheDocument();
    expect(screen.getByText("2.300.000 VND")).toBeInTheDocument();
    expect(screen.getByText("Bàn 12 · Ghế 9")).toBeInTheDocument();
    expect(screen.getByText("VINREG852B0VEG")).toBeInTheDocument();
    expect(screen.getByText("Nghiêm cấm các vận động viên lợi dụng việc tập huấn, thi đấu thể thao để thực hiện hành vi trái pháp luật.")).toBeInTheDocument();
    expect(screen.queryByText(/undefined|null|NaN/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Phiếu Buy-in")).toHaveStyle({ width: "302px", maxWidth: "100%" });
    expect(container.querySelector("svg")).toHaveAttribute("width", "150");
    expect(container.querySelector("svg")).toHaveAttribute("height", "150");
  });

  it("shows the unassigned state without inventing a table or seat", () => {
    render(
      <SeatReceipt
        tournamentName="TEST"
        playerName="Người chơi"
        tableNumber={null}
        seatNumber={null}
        receiptCode="SEAT-RECEIPT-QR"
        qrValue="SEAT-RECEIPT-QR"
      />,
    );

    expect(screen.getByText("Chưa xếp bàn")).toBeInTheDocument();
    expect(screen.queryByText(/Bàn .*Ghế/)).not.toBeInTheDocument();
  });

  it("keeps the original QR and labels refunded seats as historical", () => {
    const { container } = render(<SeatReceipt tournamentName="TEST" playerName="Người chơi" status="refunded"
      tableNumber={1} seatNumber={3} receiptCode="PAST" qrValue="PAST" />);
    expect(screen.getByText("BÀN / GHẾ KHI CẤP PHIẾU")).toBeVisible();
    expect(screen.getByText(/Bàn 1.*Ghế 3/)).toBeVisible();
    expect(screen.getByText("Phiếu chỉ dùng để đối soát. Không dùng để nhận ghế.")).toBeVisible();
    expect(screen.queryByText(/Vui lòng xuất trình|GOOD LUCK/i)).toBeNull();
    expect(container.querySelector("svg")).toBeInTheDocument();
  });
  it("marks a paid refund without presenting the receipt as confirmed", () => {
    render(<SeatReceipt tournamentName="TEST" playerName="Người chơi" status="refunded"
      tableNumber={null} seatNumber={null} receiptCode="SEAT-RECEIPT-QR"
      qrValue="SEAT-RECEIPT-QR" totalPay={6_600_000} />);

    expect(screen.queryByText("Chưa xếp bàn")).toBeNull();
    expect(screen.getByText("Đã hoàn tiền")).toBeInTheDocument();
    expect(screen.queryByText("Đã xác nhận")).not.toBeInTheDocument();
    expect(screen.getByText("6.600.000 VND")).toBeInTheDocument();
  });
});

it('shows surplus and returned funds separately from the historical buy-in price',()=>{
 const funding={intent_id:'55555555-5555-4555-8555-555555555555',received:560000,applied:510000,unallocated:50000,
 returned_unallocated_amount:0,refunded_amount:0,net_received:560000,net_applied:510000};
 const props={tournamentName:'TEST',playerName:'TEST',tableNumber:1,seatNumber:2,receiptCode:'TEST',qrValue:'TEST',totalPay:510000,funding};
 const view=render(<SeatReceipt {...props}/>);
 expect(screen.getByText('Tổng tiền đã nhận')).toBeInTheDocument();
 expect(screen.getByText('Tiền dư chưa trả')).toBeInTheDocument();
 expect(screen.getByText('50.000 VND')).toBeInTheDocument();
 view.rerender(<SeatReceipt {...props} funding={{...funding,unallocated:0,returned_unallocated_amount:50000,net_received:510000}}/>);
 expect(screen.getByText('Tiền dư đã trả')).toBeInTheDocument();
 expect(screen.queryByText('Tiền dư chưa trả')).not.toBeInTheDocument();
});
