import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {TablePot} from './TablePot';

afterEach(cleanup);
const layers=[{amount:100},{amount:50}];
it('keeps the default grouped display for classic tables',()=>{
 render(<TablePot total="150" layers={layers} formatAmount={String}/>);
 expect(screen.getByText('100')).toBeInTheDocument();
 expect(screen.getByText('50')).toBeInTheDocument();
});
it('keeps both amount toggling and side-pot details in the compact display',()=>{
 const onAmountClick=vi.fn();
 render(<TablePot compactTotal total="150" layers={layers} formatAmount={String} onAmountClick={onAmountClick} amountUnitLabel="BB"/>);
 fireEvent.click(screen.getByRole('button',{name:'150 · BB'}));
 expect(onAmountClick).toHaveBeenCalledTimes(1);
 fireEvent.click(screen.getByRole('button',{name:'Chi tiết'}));
 expect(screen.getByText('100')).toBeInTheDocument();
 expect(screen.getByText('50')).toBeInTheDocument();
});
