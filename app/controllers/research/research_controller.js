const { Op } = require("sequelize");


const { Research, ResearchDocuments, Departments, ResearchCategory, Endorsements, EndorsementRepresentative, ResearchInvestigators, DocumentTypes, BudgetBreakdownDetails, ResearchPurpose, StatusTables, User, UserAccount, UserRole, BudgetBreakdowns, sequelize } = require("../../models");
const { CREATED, INTERNAL_SERVER_ERROR, NOT_FOUND, OK, PRECONDITION_FAILED } = require('../../constants/http/status_codes');
const { researchValidator } = require("../research/research_validator")


const ResearchController = {
  create: async (req, res) => {
    if (Number(req.user.role_id) !== 2) return res.status(403).json({ message: 'Only researchers can submit research applications.' });
    const matched = researchValidator(req.body, res).validate()

    if (!matched) {
      res.status(PRECONDITION_FAILED).json({ message: 'Role Name required' });
    }

    await sequelize.transaction(async (t) => {
      try {
        const department = await User.findOne({
          attributes: ['id', 'dept_id'],
          where: { user_account_id: req.user.id },
        });

        const approvingBodies = await User.findAll({
          attributes: ['id'],
          where: { dept_id: department.dept_id },
          include: [
            {
              model: UserAccount, attributes: ['role_id'], where: { role_id: [3, 4, 5] },
              include: [{ model: UserRole, attributes: ['role_desc'] },],
              // limit: 1,
            },
          ]
        });

        const otherApprovingBodies = await User.findAll({
          attributes: ['id'],
          // where: { dept_id: department.dept_id },
          include: [
            {
              model: UserAccount, attributes: ['role_id'], where: { role_id: [6, 7] },
              include: [{ model: UserRole, attributes: ['role_desc'] },],
              // limit: 1,
            },
          ]
        });

        const endorsements = approvingBodies?.map(e => ({
          form_type_id: 1,
          endorsement_rep_id: e.id,
          status_id: 4,
        }));

        endorsements.push(...otherApprovingBodies?.map(e => ({
          form_type_id: 1,
          endorsement_rep_id: e.id,
          status_id: 4,
        })));

        const researchs = await Research.create({
          title: req.body.title,
          category: req.body.category,
          purpose_id: req.body.purpose_id,
          version_number: '1',
          research_duration: req.body.research_duration,
          ethical_considerations: req.body.ethical_considerations,
          // submitted_by: req.body.submitted_by,
          submitted_date: new Date(),
          // status_id: req.body.status_id,
          status_id: 1,
          created_by: department.id,
          Endorsements: endorsements,
        },
          {
            include: [Endorsements],
          },
          { transaction: t }
        );
        res.status(CREATED).json({ Research: researchs, Message: 'Research entry created.' });
      } catch (error) {
        res.status(INTERNAL_SERVER_ERROR).json({ message: error.message });
      }
    });
  },
  comprehensiveCreate: async (req, res) => {
    if (Number(req.user.role_id) !== 2) return res.status(403).json({ message: 'Only researchers can submit research applications.' });
    const matched = researchValidator(req.body, res).validate()

    if (!matched) {
      res.status(PRECONDITION_FAILED).json({ message: 'Role Name required' });
    }

    await sequelize.transaction(async (t) => {
      try {
        const department = await User.findOne({
          attributes: ['id', 'dept_id'],
          where: { user_account_id: req.user.id },
        });

        const approvingBodies = await User.findAll({
          attributes: ['id'],
          where: { dept_id: department.dept_id },
          include: [
            {
              model: UserAccount, attributes: ['role_id'], where: { role_id: [3, 4, 5] },
              include: [{ model: UserRole, attributes: ['role_desc'] },]
            },
          ]
        });

        const otherApprovingBodies = await User.findAll({
          attributes: ['id'],
          // where: { dept_id: department.dept_id },
          include: [
            {
              model: UserAccount, attributes: ['role_id'], where: { role_id: [6, 7] },
              include: [{ model: UserRole, attributes: ['role_desc'] },],
              // limit: 1,
            },
          ]
        });

        const endorsements = approvingBodies?.map(e => ({
          form_type_id: 1,
          endorsement_rep_id: e.id,
          status_id: 4,
        }));

        endorsements.push(...otherApprovingBodies?.map(e => ({
          form_type_id: 1,
          endorsement_rep_id: e.id,
          status_id: 4,
        })));

        const researchs = await Research.create({
          title: req.body.title,
          category: req.body.category,
          purpose_id: req.body.purpose_id,
          version_number: '1',
          research_duration: req.body.research_duration,
          ethical_considerations: req.body.ethical_considerations,
          submitted_by: req.body.submitted_by,
          submitted_date: new Date(),
          // status_id: 3,
          status_id: 1,
          ResearchInvestigators: req.body.research_investigators,
          BudgetBreakdowns: req.body.budget_breakdowns,
          Endorsements: endorsements,
          created_by: department.id,
        },
          {
            include: [ResearchInvestigators, BudgetBreakdowns, Endorsements],
          },
          { transaction: t }
        );


        res.status(CREATED).json({ Research: researchs, Message: 'Research entry created.' });
      } catch (error) {
        res.status(INTERNAL_SERVER_ERROR).json({ message: error.message });
      }
    });
  },
  all: async (req, res) => {
    await sequelize.transaction(async (t) => {
      try {

        const role_id = req.user.role_id;

        if (role_id === 2) {
          const researches = await Research.findAll({
            order: [['submitted_date', 'DESC'], ['created_at', 'DESC'], ['id', 'DESC']],
            attributes: ['id', 'title', 'category', 'purpose_id', 'version_number', 'research_duration', 'ethical_considerations', 'submitted_by', 'submitted_date', 'status_id'],
            include: [
              {
                model: User,
                attributes: ['user_account_id', 'first_name', 'middle_name', 'last_name', 'dept_id'],
                where: { user_account_id: req.user.id },
                include: [
                  { model: Departments, attributes: ['dept_name'] }
                ]
              },
              {
                model: StatusTables,
                attributes: ['id', 'status'],
              },
            ]
          });
          res.status(OK).json(researches);
          return;
        }

        if ([3, 4, 5, 6, 7, 8].includes(role_id)) {

          const endorsements = await Endorsements.findAll({
            attributes: ['research_id'],
            where: { endorsement_rep_id: req.user.id, form_type_id: 1 },
          });

          const research_ids = endorsements.map(ce => ce.research_id)

          const checkEndorsements = await Endorsements.findAll({
            where: { research_id: research_ids, form_type_id: 1 },
            include: [
              {
                model: User,
                attributes: ['id',],
                include: [
                  {
                    model: UserAccount,
                    attributes: ['role_id'],
                  }
                ]
              }
            ]
          });


          const role_status = checkEndorsements.map(ce => ({
            role_id: ce.User.UserAccount.role_id,
            research_id: ce.research_id,
            status_id: ce.status_id,
          }))

          let display_research_ids = []

          research_ids.forEach(element => {
            let rcApproved = role_status.find(rs => rs.role_id === 3 && element === rs.research_id)?.status_id === 6
            let chairApproved = role_status.find(rs => rs.role_id === 4 && element === rs.research_id)?.status_id === 6
            let deanApproved = role_status.find(rs => rs.role_id === 5 && element === rs.research_id)?.status_id === 6
            let crdStaffApproved = role_status.find(rs => rs.role_id === 6 && element === rs.research_id)?.status_id === 6

            if (role_id === 8 && rcApproved && chairApproved && deanApproved && crdStaffApproved) {
              display_research_ids.push(element)
            }
            if (role_id === 7 && rcApproved && chairApproved && deanApproved && crdStaffApproved) {
              display_research_ids.push(element)
            }
            if (role_id === 6 && rcApproved && chairApproved && deanApproved) {
              display_research_ids.push(element)
            }
            if (role_id === 5 && rcApproved && chairApproved) {
              display_research_ids.push(element)
            }
            if (role_id === 4 && rcApproved) {
              display_research_ids.push(element)
            }
            if (role_id === 3) {
              display_research_ids.push(element)
            }

          });

          const researches = await Research.findAll({
            order: [['submitted_date', 'DESC'], ['created_at', 'DESC'], ['id', 'DESC']],
            attributes: ['id', 'title', 'category', 'purpose_id', 'version_number', 'research_duration', 'ethical_considerations', 'submitted_by', 'submitted_date', 'status_id'],
            include: [
              {
                model: User,
                attributes: ['user_account_id', 'first_name', 'middle_name', 'last_name', 'dept_id'],
                // where: { user_account_id: endorsements.map(e=>e?.research_id) },
                include: [
                  { model: Departments, attributes: ['dept_name'] }
                ]
              },
              {
                model: Endorsements,
                attributes: ['endorsement_rep_id', 'status_id'],
                where: { endorsement_rep_id: req.user.id, form_type_id: 1 },
                include: {
                  model: StatusTables,
                  attributes: ['id', 'status']
                }
              }
            ],
            // where: { id: endorsements.map(e => e?.research_id) },
            where: { id: display_research_ids },
          });

          // console.log(role_status)

          res.status(OK).json(researches);
          return;
        }

        const researches = await Research.findAll({
            order: [['submitted_date', 'DESC'], ['created_at', 'DESC'], ['id', 'DESC']],
          attributes: ['id', 'title', 'category', 'purpose_id', 'version_number', 'research_duration', 'ethical_considerations', 'submitted_by', 'submitted_date', 'status_id'],
          include: [
            {
              model: User,
              attributes: ['first_name', 'middle_name', 'last_name', 'dept_id'],
              include: [
                { model: Departments, attributes: ['dept_name'] }
              ]
            },
            {
              model: StatusTables,
              attributes: ['id', 'status'],
            },
          ]

        });
        res.status(OK).json(researches);
      } catch (error) {
        res.status(INTERNAL_SERVER_ERROR).json({ message: error.message });
      }
    });
  },
  // where: {id: req.params.id},
  get: async (req, res) => {
    await sequelize.transaction(async (t) => {
      try {
        const research = await Research.findOne({
          attributes: ['id', 'title', 'category', 'purpose_id', 'version_number', 'research_duration', 'ethical_considerations', 'submitted_by', 'submitted_date', 'status_id'],
          where: { id: req.params.id },
          include: [
            {
              model: User,
              attributes: ['first_name', 'middle_name', 'last_name', 'dept_id'],
              include: [
                { model: Departments, attributes: ['dept_name'] }
              ]
            },
            {
              model: Endorsements,
              attributes: ['endorsement_rep_id', 'status_id'],
              where: { form_type_id: 1 },
              required: false,
              include: [
                { model: User, attributes: ['first_name', 'last_name'] },
                { model: StatusTables, attributes: ['status'] }
              ]
            },
            {
              model: ResearchInvestigators,
              attributes: ['id_number', 'first_name', 'middle_name', 'last_name', 'mobile_number', 'email', 'college', 'dept'],
            },
            {
              model: ResearchDocuments,
              separate: true,
              order: [['id', 'DESC']],
              attributes: ['document_title_id', 'document_filepath'],
              include: [
                {
                  model: DocumentTypes,
                  attributes: ['document_name']
                }
              ]
            },
            {
              model: BudgetBreakdowns,
              attributes: ['id', 'fund_id', 'amount', 'custom_name'],
              include: [
                {
                  model: BudgetBreakdownDetails,
                  attributes: ['fund_name']
                }
              ]
            }
          ]
        });

        const category_ids = research?.category?.split(",")?.map(item => parseInt(item))

        const categories = await ResearchCategory.findAll({
          attributes: ['id', 'research_name'],
          where: { id: category_ids }
        })


        const response = {
          title: research?.title,
          category: categories,
          purpose_id: research?.purpose_id,
          version_number: research?.version_number,
          research_duration: research?.research_duration,
          ethical_considerations: research?.ethical_considerations,
          submitted_by: research?.submitted_by,
          submitted_date: research?.submitted_date,
          endorsements: research?.Endorsements?.map(e => {
            const rep = e?.User
            const status = e?.StatusTable
            return ({
              user_account_id: e?.endorsement_rep_id,
              status_id: e?.status_id,
              remarks: e?.remarks,
              endorsement_rep_name: `${rep?.first_name} ${rep?.last_name}`,
              status: status?.status
            })
          }),
          research_investigators: research?.ResearchInvestigators?.map(item => ({
            id_number: item.id_number,
            name: `${item?.first_name} ${item?.middle_name || ''}${item?.middle_name ? ' ' : ''}${item?.last_name}`,
            mobile_number: item.mobile_number,
            email: item.email,
            college: item.college,
            dept: item.dept,
          })),
          research_documents: research?.ResearchDocuments?.map(item => {
            const doc_type = item?.DocumentType;
            return ({
              document_title_id: item?.document_title_id,
              document_filepath: item?.document_filepath,
              document_name: doc_type?.document_name,
            })
          }),
          budget_breakdowns: research?.BudgetBreakdowns?.map(item => {
            const fund = item?.BudgetBreakdownDetail;
            return ({
              id: item?.id,
              fund_id: item?.fund_id,
              custom_name: item?.custom_name,
              amount: item?.amount,
              fund_name: fund?.fund_name
            })
          }),
          User: research?.User,
        }

        // res.status(OK).json({Research: research, Categories: categories});
        res.status(OK).json({ Research: response });
        return;
      } catch (error) {
        res.status(INTERNAL_SERVER_ERROR).json({ message: error.message });
        return;
      }
    });
  },
  getAllStatic: async (req, res) => {
    try {
      const department = await User.findOne({
        attributes: ['id', 'dept_id'],
        where: { user_account_id: req.user.id },
      })

      const documentTypess = await DocumentTypes.findAll({
        attributes: ['id', 'document_name'],
      });
      const budgetBreakdownDetailss = await BudgetBreakdownDetails.findAll({
        attributes: ['id', 'fund_name', 'fund_desc'],
      });
      // const endorsementRepresentatives = await EndorsementRepresentative.findAll({
      //   attributes: ['id', 'rep_name'],
      // });
      const researchCategorys = await ResearchCategory.findAll({
        attributes: ['id', 'research_name'],
      });
      const researchPurposes = await ResearchPurpose.findAll({
        attributes: ['id', 'purpose_name'],
      });
      const statusTabless = await StatusTables.findAll({
        attributes: ['id', 'status'],
      });


      const approvingBodies = await User.findAll({
        attributes: ['id', 'first_name', 'last_name'],
        where: { dept_id: department.dept_id },
        include: [
          {
            model: UserAccount, attributes: ['role_id'], where: { role_id: [3, 4, 5, 6, 7] },
            include: [{ model: UserRole, attributes: ['role_desc'] },]
          },
        ]
      })

      // const userAccounts = await UserAccount.findAll({
      //   attributes: ['id', 'username', 'role_id', 'email', 'profile_image', 'created_by', 'created_at'],
      //   include: [
      //     {
      //       model: User,
      //       attributes: ['last_name','first_name','middle_name','contact_number'],
      //     },
      //     {
      //       model: UserRole,
      //       attributes: ['role_name', 'role_desc']
      //     },
      //   ]
      // });
      const response = {
        DocumentTypes: documentTypess,
        BudgetBreakdownDetails: budgetBreakdownDetailss,
        // EndorsementRepresentative: endorsementRepresentatives,
        ResearchCategory: researchCategorys,
        ResearchPurpose: researchPurposes,
        StatusTables: statusTabless,
        EndorsementRepresentative: approvingBodies,
      }

      res.status(OK).json({ Details: response });
      return;
    } catch (error) {
      res.status(INTERNAL_SERVER_ERROR).json({ message: error.message });
      return;
    }
  },
  getByDepartment: async (req, res) => {
    await sequelize.transaction(async (t) => {
      try {
        const dept_id = req.params.dept_id;
        const researches = await Research.findAll({
            order: [['submitted_date', 'DESC'], ['created_at', 'DESC'], ['id', 'DESC']],
          attributes: ['id', 'title', 'category', 'purpose_id', 'version_number', 'research_duration', 'ethical_considerations', 'submitted_by', 'submitted_date', 'status_id'],
          include: {
            model: User,
            attributes: ['user_account_id', 'last_name', 'first_name', 'middle_name', 'dept_id'],
            include: [
              { model: Departments, attributes: ['dept_name'] }
            ],
            where: { dept_id: dept_id }
          }
        });
        res.status(OK).json(researches);
      } catch (error) {
        res.status(INTERNAL_SERVER_ERROR).json({ message: error.message });
      }
    });
  },

  update: async (req, res) => {
    return res.status(409).json({ message: 'Use the revision form to edit and resubmit returned research.' });
  },

  updateStatus: async (req, res) => {
    if (Number(req.params.status_id) === 2) {
      return require('./research_workflow_controller').ResearchWorkflowController.complete(req, res);
    }
    return res.status(403).json({ message: 'Research status is managed by the review workflow.' });
  },

  delete: async (req, res) => {
    await sequelize.transaction(async (t) => {
      try {
        const researchs = await Research.findOne(
          {
            where: {
              id: req.params.id,
            },
          },
        );

        if (!researchs) {
          res.status(NOT_FOUND).json({
            Message: `No matching Research entry with id : ${req.params.id}`,
          });

          return;
        }
        await researchs.destroy({
          force: false,
          deleted_by: req.user.id,
        });

        res.status(OK).json({
          Message: `Research entry Removed.`,
        });
        return;
      } catch (error) {
        res.status(INTERNAL_SERVER_ERROR).json({ message: error.message });
        return;
      }
    });
  },

};

module.exports.ResearchController = ResearchController;
