"""Add organisation setup, employee brand permissions and process qualifications.

Revision ID: 0002_phase2
Revises: 0001_phase1
"""
from alembic import op
import sqlalchemy as sa
revision = '0002_phase2'
down_revision = '0001_phase1'
branch_labels = None
depends_on = None

def upgrade():
    op.create_table('teams',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('name', sa.String(100), nullable=False, unique=True),
        sa.Column('description', sa.String(500)),
        sa.Column('is_active', sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False))
    op.add_column('pods', sa.Column('team_id', sa.Integer(), nullable=True))
    with op.batch_alter_table('pods') as batch:
        batch.create_foreign_key('fk_pods_team_id_teams', 'teams', ['team_id'], ['id'])
    op.add_column('brands', sa.Column('code', sa.String(20), nullable=True))
    op.add_column('brands', sa.Column('region', sa.String(80), nullable=False, server_default='Not set'))
    op.add_column('brands', sa.Column('color', sa.String(30), nullable=False, server_default='chart-1'))
    bind = op.get_bind()
    ids = bind.execute(sa.text('SELECT id FROM brands')).fetchall()
    for row in ids:
        bind.execute(sa.text('UPDATE brands SET code = :code WHERE id = :id'), {'code': f'BR{row[0]}', 'id': row[0]})
    with op.batch_alter_table('brands') as batch:
        batch.alter_column('code', existing_type=sa.String(20), nullable=False)
        batch.create_unique_constraint('uq_brands_code', ['code'])
    op.add_column('processes', sa.Column('brand_id', sa.Integer(), nullable=True))
    op.add_column('processes', sa.Column('required_staff', sa.Integer(), nullable=False, server_default='1'))
    op.add_column('processes', sa.Column('service_goal_percent', sa.Integer(), nullable=False, server_default='80'))
    op.add_column('processes', sa.Column('service_goal_seconds', sa.Integer(), nullable=False, server_default='20'))
    process_uniques = sa.inspect(op.get_bind()).get_unique_constraints('processes')
    old_name_constraint = next((item.get('name') for item in process_uniques if item.get('column_names') == ['name']), None)
    if op.get_bind().dialect.name == 'sqlite':
        with op.batch_alter_table('processes', naming_convention={'uq': 'uq_%(table_name)s_%(column_0_name)s'}) as batch:
            batch.drop_constraint('uq_processes_name', type_='unique')
            batch.create_foreign_key('fk_processes_brand_id_brands', 'brands', ['brand_id'], ['id'])
            batch.create_unique_constraint('uq_process_brand_name', ['brand_id', 'name'])
    else:
        with op.batch_alter_table('processes') as batch:
            if old_name_constraint:
                batch.drop_constraint(old_name_constraint, type_='unique')
            batch.create_foreign_key('fk_processes_brand_id_brands', 'brands', ['brand_id'], ['id'])
            batch.create_unique_constraint('uq_process_brand_name', ['brand_id', 'name'])
    op.add_column('employees', sa.Column('home_brand_id', sa.Integer(), nullable=True))
    op.add_column('employees', sa.Column('phone', sa.String(40), nullable=True))
    op.add_column('employees', sa.Column('designation', sa.String(100), nullable=False, server_default='Associate'))
    op.add_column('employees', sa.Column('contract_hours', sa.Integer(), nullable=False, server_default='40'))
    op.add_column('employees', sa.Column('availability', sa.String(40), nullable=False, server_default='Full-time'))
    with op.batch_alter_table('employees') as batch:
        batch.create_foreign_key('fk_employees_home_brand_id_brands', 'brands', ['home_brand_id'], ['id'])
    op.create_table('employee_brand_authorizations',
        sa.Column('employee_id', sa.Integer(), sa.ForeignKey('employees.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('brand_id', sa.Integer(), sa.ForeignKey('brands.id', ondelete='CASCADE'), primary_key=True))
    op.create_table('employee_process_qualifications',
        sa.Column('employee_id', sa.Integer(), sa.ForeignKey('employees.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('process_id', sa.Integer(), sa.ForeignKey('processes.id', ondelete='CASCADE'), primary_key=True))

def downgrade():
    op.drop_table('employee_process_qualifications')
    op.drop_table('employee_brand_authorizations')
    with op.batch_alter_table('employees') as batch:
        batch.drop_constraint('fk_employees_home_brand_id_brands', type_='foreignkey')
    for col in ['availability','contract_hours','designation','phone','home_brand_id']:
        op.drop_column('employees', col)
    with op.batch_alter_table('processes') as batch:
        batch.drop_constraint('uq_process_brand_name', type_='unique')
        batch.drop_constraint('fk_processes_brand_id_brands', type_='foreignkey')
        batch.create_unique_constraint('name', ['name'])
    for col in ['service_goal_seconds','service_goal_percent','required_staff','brand_id']:
        op.drop_column('processes', col)
    with op.batch_alter_table('brands') as batch:
        batch.drop_constraint('uq_brands_code', type_='unique')
    for col in ['color','region','code']:
        op.drop_column('brands', col)
    with op.batch_alter_table('pods') as batch:
        batch.drop_constraint('fk_pods_team_id_teams', type_='foreignkey')
    op.drop_column('pods', 'team_id')
    op.drop_table('teams')
